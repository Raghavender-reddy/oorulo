-- Route inventory -> storefront listing sync to the town's hub shop (is_hub = true)
-- instead of picking a third-party RETAIL shop, and backfill any already-created
-- products onto the operating hub storefront.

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

  IF v_prod.legacy_listing_id IS NOT NULL THEN
    UPDATE public.listings
    SET
      shop_id = COALESCE(v_shop_id, shop_id),
      town_id = COALESCE(v_town_id, town_id),
      title = v_prod.name,
      category = COALESCE(NULLIF(trim(p_category), ''), category),
      price_paise = COALESCE(p_price_paise, v_var.selling_price_paise, price_paise),
      mrp_paise = COALESCE(p_mrp_paise, v_var.mrp_paise, mrp_paise),
      unit_label = COALESCE(NULLIF(v_var.package_size, ''), unit_label),
      stock_qty = v_avail,
      image_url = COALESCE(p_image_url, image_url),
      is_available = (v_avail > 0 AND v_prod.is_active AND v_var.is_active),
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
    COALESCE(p_price_paise, v_var.selling_price_paise, 1000),
    GREATEST(
      COALESCE(p_mrp_paise, v_var.mrp_paise, COALESCE(p_price_paise, v_var.selling_price_paise, 1000)),
      COALESCE(p_price_paise, v_var.selling_price_paise, 1000)
    ),
    COALESCE(NULLIF(v_var.package_size, ''), '1 unit'),
    v_avail,
    p_image_url,
    (v_avail > 0 AND v_prod.is_active AND v_var.is_active)
  )
  RETURNING id INTO v_listing_id;

  UPDATE public.products
  SET legacy_listing_id = v_listing_id
  WHERE id = p_product_id;

  RETURN v_listing_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.sync_variant_to_storefront_listing(UUID, UUID, UUID, TEXT, BIGINT, BIGINT, TEXT) TO authenticated;

-- Allow town_admins and OPERATIONS_MANAGER (who can open Inventory) to manage hub listings.
DROP POLICY IF EXISTS "Catalog RBAC manage listings" ON public.listings;
CREATE POLICY "Catalog RBAC manage listings" ON public.listings
  FOR ALL TO authenticated
  USING (public.can_manage_catalog())
  WITH CHECK (public.can_manage_catalog());

-- Backfill any existing products whose listing was synced to a non-hub shop
-- onto their town's hub shop (e.g. OoruLo Makthal).
UPDATE public.listings l
SET shop_id = hub.id,
    updated_at = now()
FROM public.products p
JOIN public.shops hub ON hub.is_hub = true AND hub.deleted_at IS NULL
WHERE p.legacy_listing_id = l.id
  AND l.town_id = hub.town_id
  AND l.shop_id <> hub.id;
