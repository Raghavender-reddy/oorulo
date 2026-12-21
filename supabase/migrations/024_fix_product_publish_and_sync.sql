-- ============================================================================
-- 022_fix_product_publish_and_sync.sql
-- Fixes:
--   1. Allow all catalog managers (including INVENTORY_MANAGER & town admins)
--      via can_manage_catalog() across catalog tables and publish/archive RPCs.
--   2. Do not block product go-live solely for an optional photo
--      (customer storefront resolves curated fallback artwork automatically)
--      or when mrp_paise = 0 (already allowed by chk_variant_price_le_mrp).
--   3. Reactivate product variants and sync linked storefront listings when
--      publishing, restoring, or archiving products.
-- ============================================================================

-- 0. Ensure can_manage_catalog() exists even if earlier migrations ran selectively
CREATE OR REPLACE FUNCTION public.can_manage_catalog()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_super_admin()
    OR EXISTS (SELECT 1 FROM public.town_admins WHERE user_id = auth.uid())
    OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER','INVENTORY_MANAGER','OPERATIONS_MANAGER']);
$$;
GRANT EXECUTE ON FUNCTION public.can_manage_catalog() TO authenticated;

-- 1. Align catalog table policies with can_manage_catalog()
DROP POLICY IF EXISTS "Catalog staff manage catalog" ON public.products;
CREATE POLICY "Catalog staff manage catalog" ON public.products
  FOR ALL TO authenticated
  USING (public.can_manage_catalog())
  WITH CHECK (public.can_manage_catalog());

DROP POLICY IF EXISTS "Public read products" ON public.products;
CREATE POLICY "Public read products" ON public.products
  FOR SELECT
  USING (is_active = true OR public.can_manage_catalog());

DROP POLICY IF EXISTS "Catalog staff manage variants" ON public.product_variants;
CREATE POLICY "Catalog staff manage variants" ON public.product_variants
  FOR ALL TO authenticated
  USING (public.can_manage_catalog())
  WITH CHECK (public.can_manage_catalog());

DROP POLICY IF EXISTS "Public read variants" ON public.product_variants;
CREATE POLICY "Public read variants" ON public.product_variants
  FOR SELECT
  USING (is_active = true OR public.can_manage_catalog());

DROP POLICY IF EXISTS "Catalog staff manage barcodes" ON public.product_barcodes;
CREATE POLICY "Catalog staff manage barcodes" ON public.product_barcodes
  FOR ALL TO authenticated
  USING (public.can_manage_catalog())
  WITH CHECK (public.can_manage_catalog());

DROP POLICY IF EXISTS "Catalog staff manage product_images" ON public.product_images;
CREATE POLICY "Catalog staff manage product_images" ON public.product_images
  FOR ALL TO authenticated
  USING (public.can_manage_catalog())
  WITH CHECK (public.can_manage_catalog());

-- 2. Publish quality check (photo & MRP=0 are allowed; category & selling price required)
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
    IF v_variant.selling_price_paise <= 0 THEN
      v_issues := array_append(v_issues, 'selling price');
    END IF;
    IF v_variant.selling_price_paise > v_variant.mrp_paise AND v_variant.mrp_paise > 0 THEN
      v_issues := array_append(v_issues, 'selling price at or below MRP');
    END IF;
  END IF;

  IF v_product.category_id IS NULL THEN
    v_issues := array_append(v_issues, 'a category');
  END IF;

  RETURN v_issues;
END;
$$;

GRANT EXECUTE ON FUNCTION public.product_publish_issues(UUID) TO authenticated;

-- 2b. Ensure hub-aware storefront listing sync exists even if 021 was not run separately
CREATE OR REPLACE FUNCTION public.sync_variant_to_storefront_listing(
  p_product_id UUID,
  p_variant_id UUID,
  p_town_id UUID DEFAULT NULL,
  p_category TEXT DEFAULT 'General',
  p_price_paise BIGINT DEFAULT NULL,
  p_mrp_paise BIGINT DEFAULT NULL,
  p_image_url TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prod public.products%ROWTYPE;
  v_var public.product_variants%ROWTYPE;
  v_shop_id UUID;
  v_town_id UUID;
  v_listing_id UUID;
  v_avail INT := 0;
  v_has_inv BOOLEAN := false;
  v_eff_price BIGINT;
  v_eff_mrp BIGINT;
BEGIN
  IF NOT (
    public.can_manage_catalog()
    OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'CATALOG_MANAGER', 'INVENTORY_MANAGER', 'OPERATIONS_MANAGER'])
  ) THEN
    RAISE EXCEPTION 'Unauthorized storefront catalog sync' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_prod FROM public.products WHERE id = p_product_id;
  SELECT * INTO v_var FROM public.product_variants WHERE id = p_variant_id;
  IF v_prod.id IS NULL OR v_var.id IS NULL THEN
    RAISE EXCEPTION 'Product or variant not found';
  END IF;

  SELECT available_qty INTO v_avail
  FROM public.inventory
  WHERE variant_id = p_variant_id
  ORDER BY updated_at DESC
  LIMIT 1;
  v_has_inv := FOUND;
  v_avail := COALESCE(v_avail, 0);

  -- Prefer the town's operating hub storefront (is_hub = true) over third-party shops.
  SELECT s.id, s.town_id INTO v_shop_id, v_town_id
  FROM public.shops s
  WHERE s.deleted_at IS NULL
    AND (p_town_id IS NULL OR s.town_id = p_town_id)
  ORDER BY (s.is_hub = true) DESC, (s.shop_kind = 'RETAIL') DESC, s.is_open DESC, s.created_at ASC
  LIMIT 1;

  IF v_shop_id IS NULL THEN
    SELECT s.id, s.town_id INTO v_shop_id, v_town_id
    FROM public.shops s
    WHERE s.deleted_at IS NULL
    ORDER BY (s.is_hub = true) DESC, (s.shop_kind = 'RETAIL') DESC, s.is_open DESC, s.created_at ASC
    LIMIT 1;
  END IF;

  v_eff_price := GREATEST(0, COALESCE(p_price_paise, v_var.selling_price_paise, 1000));
  v_eff_mrp := GREATEST(
    COALESCE(NULLIF(p_mrp_paise, 0), NULLIF(v_var.mrp_paise, 0), v_eff_price),
    v_eff_price
  );

  IF v_prod.legacy_listing_id IS NOT NULL THEN
    UPDATE public.listings
    SET
      shop_id = COALESCE(v_shop_id, shop_id),
      town_id = COALESCE(v_town_id, town_id),
      title = v_prod.name,
      category = COALESCE(NULLIF(trim(p_category), ''), category),
      price_paise = v_eff_price,
      mrp_paise = GREATEST(v_eff_mrp, v_eff_price),
      unit_label = COALESCE(NULLIF(v_var.package_size, ''), unit_label),
      stock_qty = CASE WHEN v_has_inv THEN v_avail ELSE stock_qty END,
      image_url = COALESCE(p_image_url, image_url),
      deleted_at = NULL,
      is_available = (
        (CASE WHEN v_has_inv THEN v_avail > 0 ELSE (stock_qty > 0 OR NOT v_has_inv) END)
        AND v_prod.is_active
        AND v_var.is_active
      ),
      updated_at = now()
    WHERE id = v_prod.legacy_listing_id;

    RETURN v_prod.legacy_listing_id;
  END IF;

  IF v_shop_id IS NULL THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.listings (
    shop_id,
    town_id,
    listing_type,
    title,
    description,
    category,
    price_paise,
    mrp_paise,
    unit_label,
    stock_qty,
    image_url,
    is_available
  )
  VALUES (
    v_shop_id,
    v_town_id,
    'PRODUCT',
    v_prod.name,
    v_prod.description,
    COALESCE(NULLIF(trim(p_category), ''), 'General'),
    v_eff_price,
    v_eff_mrp,
    COALESCE(NULLIF(v_var.package_size, ''), '1 unit'),
    v_avail,
    p_image_url,
    ((CASE WHEN v_has_inv THEN v_avail > 0 ELSE true END) AND v_prod.is_active AND v_var.is_active)
  )
  RETURNING id INTO v_listing_id;

  UPDATE public.products
  SET legacy_listing_id = v_listing_id
  WHERE id = p_product_id;

  RETURN v_listing_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.sync_variant_to_storefront_listing(UUID, UUID, UUID, TEXT, BIGINT, BIGINT, TEXT) TO authenticated;

-- 3. Publish product (reactivates variants, clears archive state, syncs storefront listing)
CREATE OR REPLACE FUNCTION public.publish_product(p_product_id UUID)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_issues TEXT[];
  v_product public.products%ROWTYPE;
  v_first_variant_id UUID;
  v_category_name TEXT;
  v_image_url TEXT;
BEGIN
  IF NOT public.can_manage_catalog() THEN
    RAISE EXCEPTION 'Unauthorized catalog publish' USING ERRCODE = '42501';
  END IF;

  -- Reactivate variants so re-publishing a previously paused/archived item succeeds cleanly
  UPDATE public.product_variants
  SET is_active = true,
      unit_of_measure = COALESCE(NULLIF(trim(unit_of_measure), ''), 'pc'),
      package_size = COALESCE(NULLIF(trim(package_size), ''), '1 pc'),
      updated_at = now()
  WHERE product_id = p_product_id;

  v_issues := public.product_publish_issues(p_product_id);
  IF array_length(v_issues, 1) > 0 THEN
    RAISE EXCEPTION 'Product cannot go live. Missing: %', array_to_string(v_issues, ', ')
      USING ERRCODE = 'P0010';
  END IF;

  UPDATE public.products
  SET is_active = true,
      archived_at = NULL,
      archived_by = NULL,
      archive_reason = NULL,
      updated_at = now()
  WHERE id = p_product_id
  RETURNING * INTO v_product;

  -- Sync linked storefront listing (if present or via first variant)
  SELECT pv.id INTO v_first_variant_id
  FROM public.product_variants pv
  WHERE pv.product_id = p_product_id AND pv.is_active = true
  ORDER BY pv.created_at ASC
  LIMIT 1;

  SELECT c.name INTO v_category_name
  FROM public.categories c
  WHERE c.id = v_product.category_id;

  SELECT pi.public_url INTO v_image_url
  FROM public.product_images pi
  WHERE pi.product_id = p_product_id
  ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.created_at ASC
  LIMIT 1;

  IF v_first_variant_id IS NOT NULL THEN
    PERFORM public.sync_variant_to_storefront_listing(
      p_product_id,
      v_first_variant_id,
      NULL,
      COALESCE(v_category_name, 'General'),
      NULL,
      NULL,
      v_image_url
    );
  ELSIF v_product.legacy_listing_id IS NOT NULL THEN
    UPDATE public.listings
    SET is_available = (stock_qty > 0),
        updated_at = now()
    WHERE id = v_product.legacy_listing_id;
  END IF;

  RETURN v_product;
END;
$$;

GRANT EXECUTE ON FUNCTION public.publish_product(UUID) TO authenticated;

-- 4. Archive / restore / delete RPCs aligned to can_manage_catalog() + listing availability
CREATE OR REPLACE FUNCTION public.archive_product(p_product_id UUID, p_reason TEXT)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_product public.products%ROWTYPE;
BEGIN
  IF NOT public.can_manage_catalog() THEN
    RAISE EXCEPTION 'Unauthorized catalog archive' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'An archive reason is required' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.products
  SET is_active = false,
      archived_at = now(),
      archived_by = auth.uid(),
      archive_reason = trim(p_reason),
      updated_at = now()
  WHERE id = p_product_id
  RETURNING * INTO v_product;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found' USING ERRCODE = 'P0004';
  END IF;

  UPDATE public.product_variants SET is_active = false, updated_at = now() WHERE product_id = p_product_id;

  IF v_product.legacy_listing_id IS NOT NULL THEN
    UPDATE public.listings
    SET is_available = false, updated_at = now()
    WHERE id = v_product.legacy_listing_id;
  END IF;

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
  IF NOT public.can_manage_catalog() THEN
    RAISE EXCEPTION 'Unauthorized catalog restore' USING ERRCODE = '42501';
  END IF;

  UPDATE public.product_variants SET is_active = true, updated_at = now() WHERE product_id = p_product_id;

  UPDATE public.products
  SET is_active = true,
      archived_at = NULL,
      archived_by = NULL,
      archive_reason = NULL,
      updated_at = now()
  WHERE id = p_product_id
  RETURNING * INTO v_product;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found' USING ERRCODE = 'P0004';
  END IF;

  IF v_product.legacy_listing_id IS NOT NULL THEN
    UPDATE public.listings
    SET is_available = (stock_qty > 0), updated_at = now()
    WHERE id = v_product.legacy_listing_id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (auth.uid(), 'PRODUCT_RESTORED', 'product', p_product_id::text, '{}'::jsonb);

  RETURN v_product;
END;
$$;

GRANT EXECUTE ON FUNCTION public.restore_product(UUID) TO authenticated;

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
  IF NOT public.can_manage_catalog() THEN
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

-- 5. Route storefront listing writes to catalog managers, move stranded hub products,
--    and backfill storefront listings for any already-published products.
DROP POLICY IF EXISTS "Catalog RBAC manage listings" ON public.listings;
CREATE POLICY "Catalog RBAC manage listings" ON public.listings
  FOR ALL TO authenticated
  USING (public.can_manage_catalog())
  WITH CHECK (public.can_manage_catalog());

DO $$
DECLARE
  v_fallback_hub_id UUID;
  v_fallback_town_id UUID;
  v_prod RECORD;
  v_var public.product_variants%ROWTYPE;
  v_cat_name TEXT;
  v_img_url TEXT;
  v_avail INT := 0;
  v_has_inv BOOLEAN := false;
  v_eff_price BIGINT;
  v_eff_mrp BIGINT;
  v_listing_id UUID;
BEGIN
  SELECT s.id, s.town_id
  INTO v_fallback_hub_id, v_fallback_town_id
  FROM public.shops s
  JOIN public.towns t ON t.id = s.town_id
  WHERE s.is_hub = true
    AND s.deleted_at IS NULL
  ORDER BY (t.slug = 'makthal') DESC, t.is_launched DESC, s.is_open DESC, s.created_at ASC
  LIMIT 1;

  IF v_fallback_hub_id IS NOT NULL THEN
    UPDATE public.listings l
    SET
      shop_id = COALESCE(
        (SELECT h.id FROM public.shops h
         WHERE h.is_hub = true AND h.deleted_at IS NULL AND h.town_id = l.town_id
         ORDER BY h.created_at ASC LIMIT 1),
        v_fallback_hub_id
      ),
      town_id = COALESCE(
        (SELECT h.town_id FROM public.shops h
         WHERE h.is_hub = true AND h.deleted_at IS NULL AND h.town_id = l.town_id
         ORDER BY h.created_at ASC LIMIT 1),
        v_fallback_town_id
      ),
      deleted_at = NULL,
      is_available = (
        p.is_active
        AND COALESCE(pv.is_active, true)
        AND (l.stock_qty > 0 OR pv.id IS NULL OR NOT EXISTS (SELECT 1 FROM public.inventory inv WHERE inv.variant_id = pv.id))
      ),
      updated_at = now()
    FROM public.products p
    LEFT JOIN LATERAL (
      SELECT id, is_active
      FROM public.product_variants v
      WHERE v.product_id = p.id
      ORDER BY v.is_active DESC, v.created_at ASC
      LIMIT 1
    ) pv ON true,
    public.shops cur_shop
    WHERE p.legacy_listing_id = l.id
      AND cur_shop.id = l.shop_id
      AND (
        cur_shop.is_hub = false
        OR l.deleted_at IS NOT NULL
        OR (
          p.is_active
          AND l.is_available = false
          AND (l.stock_qty > 0 OR pv.id IS NULL OR NOT EXISTS (SELECT 1 FROM public.inventory inv WHERE inv.variant_id = pv.id))
        )
      );

    FOR v_prod IN
      SELECT *
      FROM public.products
      WHERE is_active = true
        AND legacy_listing_id IS NULL
    LOOP
      SELECT * INTO v_var
      FROM public.product_variants
      WHERE product_id = v_prod.id
      ORDER BY is_active DESC, created_at ASC
      LIMIT 1;

      IF v_var.id IS NULL THEN
        CONTINUE;
      END IF;

      SELECT available_qty INTO v_avail
      FROM public.inventory
      WHERE variant_id = v_var.id
      ORDER BY updated_at DESC
      LIMIT 1;
      v_has_inv := FOUND;
      v_avail := COALESCE(v_avail, 0);

      SELECT name INTO v_cat_name
      FROM public.categories
      WHERE id = v_prod.category_id;

      SELECT public_url INTO v_img_url
      FROM public.product_images
      WHERE product_id = v_prod.id
      ORDER BY is_primary DESC, sort_order ASC, created_at ASC
      LIMIT 1;

      v_eff_price := GREATEST(0, COALESCE(v_var.selling_price_paise, 1000));
      v_eff_mrp := GREATEST(COALESCE(NULLIF(v_var.mrp_paise, 0), v_eff_price), v_eff_price);

      INSERT INTO public.listings (
        shop_id, town_id, listing_type, title, description, category,
        price_paise, mrp_paise, unit_label, stock_qty, image_url, is_available
      )
      VALUES (
        v_fallback_hub_id,
        v_fallback_town_id,
        'PRODUCT',
        v_prod.name,
        v_prod.description,
        COALESCE(NULLIF(trim(v_cat_name), ''), 'General'),
        v_eff_price,
        v_eff_mrp,
        COALESCE(NULLIF(trim(v_var.package_size), ''), '1 unit'),
        v_avail,
        v_img_url,
        (v_var.is_active AND (v_avail > 0 OR NOT v_has_inv))
      )
      RETURNING id INTO v_listing_id;

      UPDATE public.products
      SET legacy_listing_id = v_listing_id
      WHERE id = v_prod.id;
    END LOOP;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
