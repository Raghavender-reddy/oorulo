-- Makes every hub listing that has no product record show up in Admin > Inventory:
-- creates a product + one variant (SKU, MRP, price, pack size) and a warehouse stock row
-- using the listing's current stock. Safe to run again (skips listings already linked).
-- Change the town slug if your town is not Makthal. Run in Supabase SQL Editor.
DO $$
DECLARE
  v_town UUID;
  v_hub UUID;
  v_wh UUID;
  v_n INT;
BEGIN
  SELECT id INTO v_town FROM public.towns WHERE slug = 'makthal';
  IF v_town IS NULL THEN RAISE EXCEPTION 'Town slug not found. Change it in this script.'; END IF;
  SELECT id INTO v_hub FROM public.shops
   WHERE town_id = v_town AND is_hub = true AND deleted_at IS NULL ORDER BY created_at LIMIT 1;
  IF v_hub IS NULL THEN RAISE EXCEPTION 'This town has no hub shop.'; END IF;
  SELECT id INTO v_wh FROM public.warehouses WHERE town_id = v_town ORDER BY created_at LIMIT 1;
  IF v_wh IS NULL THEN RAISE EXCEPTION 'This town has no warehouse. Open Admin > Inventory once, or create one first.'; END IF;

  -- 1. products (one per unlinked listing)
  INSERT INTO public.products (category_id, legacy_listing_id, name, slug, description, search_keywords, is_active)
  SELECT c.id, l.id, l.title,
         trim(both '-' from regexp_replace(lower(l.title || ' ' || l.unit_label), '[^a-z0-9]+', '-', 'g')) || '-' || substr(l.id::text, 1, 6),
         l.description,
         ARRAY(SELECT DISTINCT w FROM unnest(string_to_array(lower(regexp_replace(l.title, '[^a-zA-Z0-9 ]', ' ', 'g')), ' ')) w WHERE length(w) > 1),
         true
    FROM public.listings l
    LEFT JOIN public.categories c ON lower(c.name) = lower(trim(l.category))
   WHERE l.shop_id = v_hub AND l.deleted_at IS NULL AND l.listing_type = 'PRODUCT'
     AND NOT EXISTS (SELECT 1 FROM public.products p WHERE p.legacy_listing_id = l.id);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'Products created: %', v_n;

  -- 2. one variant each
  INSERT INTO public.product_variants (product_id, sku, variant_name, unit_of_measure, package_size, mrp_paise, selling_price_paise, tax_bps, is_active)
  SELECT p.id, 'SEED-' || upper(replace(l.id::text, '-', '')), l.unit_label, 'unit', l.unit_label,
         COALESCE(l.mrp_paise, l.price_paise), l.price_paise, 0, true
    FROM public.products p
    JOIN public.listings l ON l.id = p.legacy_listing_id
   WHERE l.shop_id = v_hub
     AND NOT EXISTS (SELECT 1 FROM public.product_variants v WHERE v.product_id = p.id);

  -- 3. photo (only where the listing already has one)
  INSERT INTO public.product_images (product_id, public_url, is_primary, sort_order)
  SELECT p.id, l.image_url, true, 0
    FROM public.products p
    JOIN public.listings l ON l.id = p.legacy_listing_id
   WHERE l.shop_id = v_hub AND NULLIF(trim(COALESCE(l.image_url, '')), '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.product_images i WHERE i.product_id = p.id);

  -- 4. warehouse stock = the stock the listing shows now
  INSERT INTO public.inventory (warehouse_id, variant_id, physical_qty, min_stock_threshold)
  SELECT v_wh, pv.id, GREATEST(l.stock_qty, 0), 10
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
    JOIN public.listings l ON l.id = p.legacy_listing_id
   WHERE l.shop_id = v_hub
  ON CONFLICT (warehouse_id, variant_id) DO NOTHING;

  RAISE NOTICE 'Done. Open Admin > Inventory to check.';
END $$;
