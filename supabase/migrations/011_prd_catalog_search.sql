-- ============================================================================
-- OORULO PRD — CATALOG, SEARCH & INVENTORY COMPLETION
--   R-INV-01  Filter / search / server-side paging helpers
--   R-INV-02  Full product edit + price/status change history
--   R-INV-03  Archive instead of delete; block delete with order history
--   R-INV-04  Publish quality gate (image, unit, MRP, price, tax, category)
--   R-INV-05  Earliest-expiry-first picking, expiring-soon list, write-off
--   R-SRCH-01 Fuzzy + Telugu keyword search, item requests
--   R-CATG-01 Category tree with order/image; safe delete
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. PRODUCT ARCHIVING & PUBLISH QUALITY GATE (R-INV-02/03/04)
-- ----------------------------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS archived_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS archive_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_products_active_archived
  ON public.products (is_active, archived_at);

CREATE OR REPLACE FUNCTION public.product_publish_issues(p_product_id UUID)
RETURNS TEXT[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_product public.products%ROWTYPE;
  v_variant public.product_variants%ROWTYPE;
  v_issues TEXT[] := ARRAY[]::TEXT[];
BEGIN
  SELECT * INTO v_product FROM public.products WHERE id = p_product_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found' USING ERRCODE = 'P0004';
  END IF;

  SELECT * INTO v_variant
  FROM public.product_variants
  WHERE product_id = p_product_id AND is_active = true
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_variant.id IS NULL THEN
    v_issues := array_append(v_issues, 'an active variant with pack size');
  ELSE
    IF NULLIF(trim(COALESCE(v_variant.package_size, '')), '') IS NULL
       OR NULLIF(trim(COALESCE(v_variant.unit_of_measure, '')), '') IS NULL THEN
      v_issues := array_append(v_issues, 'pack size and unit');
    END IF;
    IF v_variant.mrp_paise <= 0 THEN
      v_issues := array_append(v_issues, 'MRP');
    END IF;
    IF v_variant.selling_price_paise <= 0 THEN
      v_issues := array_append(v_issues, 'selling price');
    END IF;
    IF v_variant.selling_price_paise > v_variant.mrp_paise AND v_variant.mrp_paise > 0 THEN
      v_issues := array_append(v_issues, 'selling price at or below MRP');
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.product_images pi
    WHERE pi.product_id = p_product_id AND NULLIF(trim(COALESCE(pi.public_url, '')), '') IS NOT NULL
  ) THEN
    v_issues := array_append(v_issues, 'a product image');
  END IF;

  IF v_product.category_id IS NULL THEN
    v_issues := array_append(v_issues, 'a category');
  END IF;

  RETURN v_issues;
END;
$$;

GRANT EXECUTE ON FUNCTION public.product_publish_issues(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.trg_product_publish_gate()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_issues TEXT[];
BEGIN
  IF NEW.is_active = true AND COALESCE(OLD.is_active, false) = false THEN
    v_issues := public.product_publish_issues(NEW.id);
    IF array_length(v_issues, 1) > 0 THEN
      RAISE EXCEPTION 'Product cannot go live. Missing: %', array_to_string(v_issues, ', ')
        USING ERRCODE = 'P0010';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_product_publish_gate ON public.products;
CREATE TRIGGER trg_product_publish_gate
  BEFORE UPDATE OF is_active ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.trg_product_publish_gate();

CREATE OR REPLACE FUNCTION public.publish_product(p_product_id UUID)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_issues TEXT[];
  v_product public.products%ROWTYPE;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CATALOG_MANAGER']) THEN
    RAISE EXCEPTION 'Unauthorized catalog publish' USING ERRCODE = '42501';
  END IF;

  v_issues := public.product_publish_issues(p_product_id);
  IF array_length(v_issues, 1) > 0 THEN
    RAISE EXCEPTION 'Product cannot go live. Missing: %', array_to_string(v_issues, ', ')
      USING ERRCODE = 'P0010';
  END IF;

  UPDATE public.products
  SET is_active = true, archived_at = NULL, archived_by = NULL, archive_reason = NULL
  WHERE id = p_product_id
  RETURNING * INTO v_product;

  RETURN v_product;
END;
$$;

GRANT EXECUTE ON FUNCTION public.publish_product(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.archive_product(p_product_id UUID, p_reason TEXT)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_product public.products%ROWTYPE;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CATALOG_MANAGER']) THEN
    RAISE EXCEPTION 'Unauthorized catalog archive' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'An archive reason is required' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.products
  SET is_active = false,
      archived_at = now(),
      archived_by = auth.uid(),
      archive_reason = trim(p_reason)
  WHERE id = p_product_id
  RETURNING * INTO v_product;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found' USING ERRCODE = 'P0004';
  END IF;

  UPDATE public.product_variants SET is_active = false WHERE product_id = p_product_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (auth.uid(), 'PRODUCT_ARCHIVED', 'product', p_product_id::text,
          jsonb_build_object('reason', trim(p_reason)));

  RETURN v_product;
END;
$$;

GRANT EXECUTE ON FUNCTION public.archive_product(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.restore_product(p_product_id UUID)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_product public.products%ROWTYPE;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CATALOG_MANAGER']) THEN
    RAISE EXCEPTION 'Unauthorized catalog restore' USING ERRCODE = '42501';
  END IF;

  UPDATE public.product_variants SET is_active = true WHERE product_id = p_product_id;

  UPDATE public.products
  SET is_active = true, archived_at = NULL, archived_by = NULL, archive_reason = NULL
  WHERE id = p_product_id
  RETURNING * INTO v_product;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found' USING ERRCODE = 'P0004';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (auth.uid(), 'PRODUCT_RESTORED', 'product', p_product_id::text, '{}'::jsonb);

  RETURN v_product;
END;
$$;

GRANT EXECUTE ON FUNCTION public.restore_product(UUID) TO authenticated;

-- Permanent delete only when the product has never appeared on an order.
CREATE OR REPLACE FUNCTION public.delete_product_safe(p_product_id UUID, p_reason TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_legacy UUID;
  v_has_history BOOLEAN;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CATALOG_MANAGER']) THEN
    RAISE EXCEPTION 'Unauthorized catalog delete' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'A delete reason is required' USING ERRCODE = 'P0002';
  END IF;

  SELECT legacy_listing_id INTO v_legacy FROM public.products WHERE id = p_product_id;

  SELECT EXISTS (
    SELECT 1 FROM public.order_items oi
    WHERE (v_legacy IS NOT NULL AND oi.listing_id = v_legacy)
       OR oi.variant_id IN (SELECT id FROM public.product_variants WHERE product_id = p_product_id)
  ) INTO v_has_history;

  IF v_has_history THEN
    RAISE EXCEPTION 'This product has order history. Archive it instead of deleting.'
      USING ERRCODE = 'P0011';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (auth.uid(), 'PRODUCT_DELETED', 'product', p_product_id::text,
          jsonb_build_object('reason', trim(p_reason)));

  DELETE FROM public.products WHERE id = p_product_id;
  RETURN FOUND;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_product_safe(UUID, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. CHANGE HISTORY: PRICE, STATUS & STOCK (R-INV-09)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_audit_variant_price()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.selling_price_paise IS DISTINCT FROM OLD.selling_price_paise
     OR NEW.mrp_paise IS DISTINCT FROM OLD.mrp_paise THEN
    INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (
      auth.uid(), 'PRICE_CHANGED', 'product_variant', NEW.id::text,
      jsonb_build_object(
        'old_price_paise', OLD.selling_price_paise,
        'new_price_paise', NEW.selling_price_paise,
        'old_mrp_paise', OLD.mrp_paise,
        'new_mrp_paise', NEW.mrp_paise
      )
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_variant_price ON public.product_variants;
CREATE TRIGGER trg_audit_variant_price
  AFTER UPDATE OF selling_price_paise, mrp_paise ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.trg_audit_variant_price();

CREATE OR REPLACE FUNCTION public.trg_audit_product_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (
      auth.uid(), CASE WHEN NEW.is_active THEN 'PRODUCT_ENABLED' ELSE 'PRODUCT_DISABLED' END,
      'product', NEW.id::text,
      jsonb_build_object('previous', OLD.is_active, 'next', NEW.is_active)
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_product_status ON public.products;
CREATE TRIGGER trg_audit_product_status
  AFTER UPDATE OF is_active ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.trg_audit_product_status();

CREATE OR REPLACE FUNCTION public.trg_audit_inventory_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.physical_qty IS DISTINCT FROM OLD.physical_qty
     OR NEW.min_stock_threshold IS DISTINCT FROM OLD.min_stock_threshold THEN
    INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (
      auth.uid(), 'STOCK_CHANGED', 'inventory', NEW.id::text,
      jsonb_build_object(
        'variant_id', NEW.variant_id,
        'warehouse_id', NEW.warehouse_id,
        'old_physical_qty', OLD.physical_qty,
        'new_physical_qty', NEW.physical_qty,
        'old_threshold', OLD.min_stock_threshold,
        'new_threshold', NEW.min_stock_threshold
      )
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_inventory_change ON public.inventory;
CREATE TRIGGER trg_audit_inventory_change
  AFTER UPDATE OF physical_qty, min_stock_threshold ON public.inventory
  FOR EACH ROW EXECUTE FUNCTION public.trg_audit_inventory_change();

-- ----------------------------------------------------------------------------
-- 3. EARLIEST-EXPIRY-FIRST PICKING (R-INV-05)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_pick_batches(p_variant_id UUID, p_qty INT)
RETURNS TABLE (
  batch_id UUID,
  batch_number TEXT,
  expiry_date DATE,
  remaining_qty INT,
  take_qty INT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH ranked AS (
    SELECT
      b.id,
      b.batch_number,
      b.expiry_date,
      b.remaining_qty,
      COALESCE(SUM(b.remaining_qty) OVER (
        ORDER BY b.expiry_date ASC NULLS LAST, b.created_at ASC
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
      ), 0) AS cumulative_qty
    FROM public.inventory_batches b
    WHERE b.variant_id = p_variant_id
      AND b.remaining_qty > 0
      AND (b.expiry_date IS NULL OR b.expiry_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date)
  )
  SELECT
    id,
    batch_number,
    expiry_date,
    remaining_qty,
    GREATEST(0, LEAST(remaining_qty, p_qty - (cumulative_qty - remaining_qty)))::int
  FROM ranked
  WHERE cumulative_qty - remaining_qty < p_qty
  ORDER BY expiry_date ASC NULLS LAST;
$$;

GRANT EXECUTE ON FUNCTION public.get_pick_batches(UUID, INT) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_expiring_batches(p_days INT DEFAULT 7, p_town_id UUID DEFAULT NULL)
RETURNS TABLE (
  batch_id UUID,
  variant_id UUID,
  batch_number TEXT,
  title TEXT,
  expiry_date DATE,
  remaining_qty INT,
  warehouse_name TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    b.id,
    b.variant_id,
    b.batch_number,
    pv.variant_name,
    b.expiry_date,
    b.remaining_qty,
    w.name
  FROM public.inventory_batches b
  JOIN public.product_variants pv ON pv.id = b.variant_id
  JOIN public.warehouses w ON w.id = b.warehouse_id
  WHERE b.remaining_qty > 0
    AND b.expiry_date IS NOT NULL
    AND b.expiry_date <= (now() AT TIME ZONE 'Asia/Kolkata')::date + GREATEST(p_days, 1)
    AND (p_town_id IS NULL OR w.town_id = p_town_id OR w.is_central = true)
  ORDER BY b.expiry_date ASC;
$$;

GRANT EXECUTE ON FUNCTION public.get_expiring_batches(INT, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.write_off_expired_stock(p_warehouse_id UUID DEFAULT NULL)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r RECORD;
  v_total INT;
  v_batches INT := 0;
  v_inv public.inventory%ROWTYPE;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER']) THEN
    RAISE EXCEPTION 'Unauthorized stock write-off' USING ERRCODE = '42501';
  END IF;

  FOR r IN
    SELECT b.warehouse_id, b.variant_id, SUM(b.remaining_qty) AS qty
    FROM public.inventory_batches b
    WHERE b.remaining_qty > 0
      AND b.expiry_date IS NOT NULL
      AND b.expiry_date < (now() AT TIME ZONE 'Asia/Kolkata')::date
      AND (p_warehouse_id IS NULL OR b.warehouse_id = p_warehouse_id)
    GROUP BY b.warehouse_id, b.variant_id
  LOOP
    v_total := r.qty;

    UPDATE public.inventory_batches
    SET remaining_qty = 0
    WHERE warehouse_id = r.warehouse_id AND variant_id = r.variant_id
      AND remaining_qty > 0 AND expiry_date IS NOT NULL
      AND expiry_date < (now() AT TIME ZONE 'Asia/Kolkata')::date;

    SELECT * INTO v_inv FROM public.inventory
    WHERE warehouse_id = r.warehouse_id AND variant_id = r.variant_id
    FOR UPDATE;

    IF FOUND THEN
      UPDATE public.inventory
      SET expired_qty = expired_qty + v_total, updated_at = now()
      WHERE id = v_inv.id;

      INSERT INTO public.stock_movements (
        warehouse_id, variant_id, movement_type, qty_delta,
        previous_qty, new_qty, reason, updated_by
      )
      VALUES (
        r.warehouse_id, r.variant_id, 'EXPIRED', -v_total,
        v_inv.physical_qty, v_inv.physical_qty,
        'Expired stock written off from batches', auth.uid()
      );
    END IF;

    v_batches := v_batches + 1;
  END LOOP;

  RETURN v_batches;
END;
$$;

GRANT EXECUTE ON FUNCTION public.write_off_expired_stock(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. FUZZY SEARCH & ITEM REQUESTS (R-SRCH-01)
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

SET search_path = public, extensions;
CREATE INDEX IF NOT EXISTS idx_products_name_trgm
  ON public.products USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_products_keywords_gin
  ON public.products USING gin (search_keywords);
SET search_path = public;

CREATE OR REPLACE FUNCTION public.search_products(
  p_town_id UUID DEFAULT NULL,
  p_query TEXT DEFAULT '',
  p_category_id UUID DEFAULT NULL,
  p_limit INT DEFAULT 20
)
RETURNS TABLE (
  product_id UUID,
  variant_id UUID,
  listing_id UUID,
  title TEXT,
  brand TEXT,
  category TEXT,
  unit_label TEXT,
  mrp_paise BIGINT,
  selling_price_paise BIGINT,
  image_url TEXT,
  in_stock BOOLEAN,
  available_qty INT,
  match_score REAL
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  WITH q AS (
    SELECT NULLIF(trim(COALESCE(p_query, '')), '') AS term
  ),
  matched AS (
    SELECT
      p.id,
      GREATEST(
        similarity(p.name, COALESCE(q.term, '')),
        CASE WHEN q.term IS NULL THEN 0 ELSE
          CASE WHEN p.name ILIKE '%' || q.term || '%' THEN 0.9 ELSE 0 END
        END,
        CASE WHEN q.term IS NULL THEN 0 ELSE
          CASE WHEN EXISTS (
            SELECT 1 FROM unnest(p.search_keywords) k WHERE k ILIKE '%' || q.term || '%'
          ) THEN 0.8 ELSE 0 END
        END
      )::real AS score
    FROM public.products p
    CROSS JOIN q
    LEFT JOIN public.brands b ON b.id = p.brand_id
    WHERE p.is_active = true
      AND p.archived_at IS NULL
      AND (p_category_id IS NULL OR p.category_id = p_category_id)
      AND (
        q.term IS NULL
        OR p.name ILIKE '%' || q.term || '%'
        OR COALESCE(b.name, '') ILIKE '%' || q.term || '%'
        OR similarity(p.name, q.term) > 0.25
        OR EXISTS (SELECT 1 FROM unnest(p.search_keywords) k WHERE k ILIKE '%' || q.term || '%')
        OR EXISTS (
          SELECT 1 FROM public.product_variants pv
          JOIN public.product_barcodes pb ON pb.variant_id = pv.id
          WHERE pv.product_id = p.id AND pb.barcode = q.term
        )
        OR EXISTS (
          SELECT 1 FROM public.product_variants pv
          WHERE pv.product_id = p.id AND pv.sku ILIKE '%' || q.term || '%'
        )
      )
  )
  SELECT
    p.id,
    pv.id,
    p.legacy_listing_id,
    p.name,
    b.name,
    COALESCE(c.name, 'Grocery Essentials'),
    COALESCE(pv.package_size || ' ' || pv.unit_of_measure, '1 unit'),
    pv.mrp_paise,
    pv.selling_price_paise,
    (SELECT pi.public_url FROM public.product_images pi
      WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1),
    COALESCE(SUM(i.available_qty), 0) > 0,
    LEAST(COALESCE(SUM(i.available_qty), 0), 50)::int,
    m.score
  FROM matched m
  JOIN public.products p ON p.id = m.id
  JOIN public.product_variants pv ON pv.product_id = p.id AND pv.is_active = true
  LEFT JOIN public.brands b ON b.id = p.brand_id
  LEFT JOIN public.categories c ON c.id = p.category_id
  LEFT JOIN public.inventory i ON i.variant_id = pv.id
  LEFT JOIN public.warehouses w
    ON w.id = i.warehouse_id AND w.is_operational = true
   AND (p_town_id IS NULL OR w.town_id = p_town_id OR w.is_central = true)
  GROUP BY p.id, pv.id, p.name, b.name, c.name, pv.package_size,
           pv.unit_of_measure, pv.mrp_paise, pv.selling_price_paise, m.score
  ORDER BY m.score DESC, p.name ASC
  LIMIT GREATEST(COALESCE(p_limit, 20), 1);
$$;

GRANT EXECUTE ON FUNCTION public.search_products(UUID, TEXT, UUID, INT) TO anon, authenticated;

CREATE TABLE IF NOT EXISTS public.item_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  town_id UUID REFERENCES public.towns(id) ON DELETE SET NULL,
  raw_query TEXT NOT NULL CHECK (char_length(trim(raw_query)) BETWEEN 2 AND 200),
  phone TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'SOURCED', 'DECLINED')),
  resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_item_requests_status
  ON public.item_requests (status, created_at DESC);

ALTER TABLE public.item_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users create item requests" ON public.item_requests;
CREATE POLICY "Users create item requests" ON public.item_requests
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users read own item requests" ON public.item_requests;
CREATE POLICY "Users read own item requests" ON public.item_requests
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CATALOG_MANAGER']));

DROP POLICY IF EXISTS "Catalog staff resolve item requests" ON public.item_requests;
CREATE POLICY "Catalog staff resolve item requests" ON public.item_requests
  FOR UPDATE TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CATALOG_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CATALOG_MANAGER']));

GRANT SELECT, INSERT, UPDATE ON public.item_requests TO authenticated;

CREATE OR REPLACE FUNCTION public.request_item(p_query TEXT, p_town_id UUID DEFAULT NULL, p_phone TEXT DEFAULT NULL)
RETURNS public.item_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.item_requests%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to request an item' USING ERRCODE = '42501';
  END IF;
  IF char_length(trim(COALESCE(p_query, ''))) < 2 THEN
    RAISE EXCEPTION 'Type at least 2 characters' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.item_requests (user_id, town_id, raw_query, phone)
  VALUES (auth.uid(), p_town_id, trim(p_query), NULLIF(trim(COALESCE(p_phone, '')), ''))
  RETURNING * INTO v_row;

  PERFORM public.raise_ops_alert(
    'LOW_STOCK', 'LOW',
    'Item request: ' || trim(p_query),
    'A customer asked us to source an item that is not in the catalog.',
    NULL, NULL, NULL, p_town_id,
    jsonb_build_object('item_request_id', v_row.id)
  );

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.request_item(TEXT, UUID, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. CATEGORY TREE & SAFE DELETE (R-CATG-01)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_category_tree(p_service_slug TEXT DEFAULT NULL)
RETURNS TABLE (
  id UUID,
  parent_id UUID,
  name TEXT,
  slug TEXT,
  image_url TEXT,
  sort_order INT,
  product_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    c.id,
    c.parent_id,
    c.name,
    c.slug,
    c.image_url,
    c.sort_order,
    (SELECT COUNT(*) FROM public.products p
      WHERE p.category_id = c.id AND p.is_active = true AND p.archived_at IS NULL)
  FROM public.categories c
  LEFT JOIN public.services s ON s.id = c.service_id
  WHERE c.is_active = true
    AND (p_service_slug IS NULL OR s.slug = p_service_slug OR c.service_id IS NULL)
  ORDER BY c.parent_id NULLS FIRST, c.sort_order ASC, c.name ASC;
$$;

GRANT EXECUTE ON FUNCTION public.get_category_tree(TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.delete_category_safe(p_category_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CATALOG_MANAGER']) THEN
    RAISE EXCEPTION 'Unauthorized category delete' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (SELECT 1 FROM public.products WHERE category_id = p_category_id)
     OR EXISTS (SELECT 1 FROM public.categories WHERE parent_id = p_category_id) THEN
    RAISE EXCEPTION 'This category has products or sub-categories. Disable it instead.'
      USING ERRCODE = 'P0011';
  END IF;

  DELETE FROM public.categories WHERE id = p_category_id;
  RETURN FOUND;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_category_safe(UUID) TO authenticated;
