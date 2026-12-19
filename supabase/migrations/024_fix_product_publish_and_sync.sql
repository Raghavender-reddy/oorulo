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

-- 5. Route storefront listing writes to catalog managers and move stranded hub products
DROP POLICY IF EXISTS "Catalog RBAC manage listings" ON public.listings;
CREATE POLICY "Catalog RBAC manage listings" ON public.listings
  FOR ALL TO authenticated
  USING (public.can_manage_catalog())
  WITH CHECK (public.can_manage_catalog());

UPDATE public.listings l
SET shop_id = hub.id,
    updated_at = now()
FROM public.products p
JOIN public.shops hub ON hub.is_hub = true AND hub.deleted_at IS NULL
WHERE p.legacy_listing_id = l.id
  AND l.town_id = hub.town_id
  AND l.shop_id <> hub.id;
