-- ============================================================================
-- 037: Strictly one warehouse per town + migrate central DC stock into town hub
-- ============================================================================
-- Root cause fixed:
--   1. Previously OORULO-CENTRAL-01 (Anand, ...0001) held inventory written by
--      the hardcoded CENTRAL_WAREHOUSE_ID in the Inventory/Warehouse UI, while
--      Makthal checkout picked OORULO-MAKTHAL-HUB (...0004) -> "Insufficient
--      available stock" even when listings.stock_qty showed items in stock.
--   2. The unique index on warehouses was partial (WHERE hub_shop_id IS NOT NULL),
--      allowing multiple warehouses per town (plus is_central cross-town leakage).
--   3. create_order_atomic_v2 picked the oldest variant (ORDER BY created_at ASC)
--      instead of an active variant with stock in that town's warehouse.
--   4. Two competing inventory->listing triggers updated listings without scoping
--      to the listing's town warehouse.
-- ============================================================================

-- 0. Drop the legacy cross-town trigger before merging inventory rows.
DROP TRIGGER IF EXISTS trg_sync_inventory_to_listing ON public.inventory;

-- 1. Move any stock & ops data from the legacy central warehouse (OORULO-CENTRAL-01)
--    into the operating town's hub warehouse (Makthal by priority), and merge any
--    duplicate warehouses sharing the same town_id so every town has at most one.
DO $$
DECLARE
  v_src_id UUID;
  v_dst_id UUID;
  v_dup RECORD;
  v_town RECORD;
  v_pick RECORD;
  v_existing_pick UUID;
  v_central_id CONSTANT UUID := 'e1000000-0000-4000-8000-000000000001';
BEGIN
  -- 1a. Ensure every operating hub shop's town has a hub warehouse linked via hub_shop_id.
  FOR v_town IN
    SELECT s.id AS shop_id, s.town_id, s.name AS shop_name, s.address_line, s.location, t.slug AS town_slug
    FROM public.shops s
    JOIN public.towns t ON t.id = s.town_id
    WHERE s.is_hub = true
      AND s.deleted_at IS NULL
  LOOP
    SELECT w.id INTO v_dst_id
    FROM public.warehouses w
    WHERE w.town_id = v_town.town_id
    ORDER BY (w.hub_shop_id = v_town.shop_id) DESC,
             (w.hub_shop_id IS NOT NULL) DESC,
             w.is_operational DESC,
             w.is_central ASC,
             w.created_at ASC
    LIMIT 1;

    IF v_dst_id IS NOT NULL THEN
      UPDATE public.warehouses
      SET hub_shop_id = COALESCE(hub_shop_id, v_town.shop_id),
          is_central = false,
          updated_at = now()
      WHERE id = v_dst_id;
    ELSE
      INSERT INTO public.warehouses (
        town_id, code, name, address, location, is_operational, is_central, hub_shop_id
      )
      VALUES (
        v_town.town_id,
        upper('OORULO-' || regexp_replace(v_town.town_slug, '[^a-zA-Z0-9]+', '-', 'g') || '-HUB'),
        v_town.shop_name || ' Hub',
        COALESCE(NULLIF(trim(v_town.address_line), ''), v_town.shop_name),
        v_town.location,
        true,
        false,
        v_town.shop_id
      );
    END IF;
  END LOOP;

  -- 1b. Determine the primary operating town hub warehouse (Makthal first).
  SELECT w.id INTO v_dst_id
  FROM public.warehouses w
  JOIN public.towns t ON t.id = w.town_id
  LEFT JOIN public.shops s ON s.id = w.hub_shop_id AND s.deleted_at IS NULL
  WHERE w.is_operational = true
    AND (s.is_hub = true OR w.hub_shop_id IS NOT NULL)
  ORDER BY (t.slug = 'makthal') DESC, t.is_launched DESC, w.created_at ASC
  LIMIT 1;

  -- Helper merge pattern for the legacy central warehouse (...0001) when it is
  -- different from the active operating hub warehouse (e.g., Anand ...0002 vs Makthal ...0004).
  SELECT w.id INTO v_src_id
  FROM public.warehouses w
  WHERE w.id = v_central_id OR w.is_central = true
  ORDER BY (w.id = v_central_id) DESC
  LIMIT 1;

  IF v_src_id IS NOT NULL AND v_dst_id IS NOT NULL AND v_src_id <> v_dst_id THEN
    -- Merge inventory rows into v_dst_id (sum quantities, keep highest thresholds).
    INSERT INTO public.inventory (
      warehouse_id, variant_id, physical_qty, reserved_qty, damaged_qty, expired_qty,
      min_stock_threshold, target_stock_level, updated_at
    )
    SELECT
      v_dst_id, i.variant_id, i.physical_qty, i.reserved_qty, i.damaged_qty, i.expired_qty,
      i.min_stock_threshold, i.target_stock_level, now()
    FROM public.inventory i
    WHERE i.warehouse_id = v_src_id
    ON CONFLICT (warehouse_id, variant_id) DO UPDATE SET
      physical_qty = public.inventory.physical_qty + EXCLUDED.physical_qty,
      reserved_qty = public.inventory.reserved_qty + EXCLUDED.reserved_qty,
      damaged_qty = public.inventory.damaged_qty + EXCLUDED.damaged_qty,
      expired_qty = public.inventory.expired_qty + EXCLUDED.expired_qty,
      min_stock_threshold = GREATEST(public.inventory.min_stock_threshold, EXCLUDED.min_stock_threshold),
      target_stock_level = GREATEST(public.inventory.target_stock_level, EXCLUDED.target_stock_level),
      updated_at = now();

    DELETE FROM public.inventory WHERE warehouse_id = v_src_id;

    -- Merge batches into v_dst_id.
    INSERT INTO public.inventory_batches (
      warehouse_id, variant_id, batch_number, expiry_date, received_qty, remaining_qty, created_at
    )
    SELECT
      v_dst_id, b.variant_id, b.batch_number, b.expiry_date, b.received_qty, b.remaining_qty, b.created_at
    FROM public.inventory_batches b
    WHERE b.warehouse_id = v_src_id
    ON CONFLICT (warehouse_id, variant_id, batch_number) DO UPDATE SET
      received_qty = public.inventory_batches.received_qty + EXCLUDED.received_qty,
      remaining_qty = public.inventory_batches.remaining_qty + EXCLUDED.remaining_qty,
      expiry_date = COALESCE(public.inventory_batches.expiry_date, EXCLUDED.expiry_date);

    DELETE FROM public.inventory_batches WHERE warehouse_id = v_src_id;

    -- Repoint non-unique references.
    UPDATE public.inventory_reservations SET warehouse_id = v_dst_id WHERE warehouse_id = v_src_id;
    UPDATE public.stock_movements SET warehouse_id = v_dst_id WHERE warehouse_id = v_src_id;
    UPDATE public.order_fulfillments SET warehouse_id = v_dst_id WHERE warehouse_id = v_src_id;
    UPDATE public.stock_counts SET warehouse_id = v_dst_id WHERE warehouse_id = v_src_id;

    -- Merge order_pick_tasks avoiding UNIQUE (order_id, warehouse_id).
    FOR v_pick IN SELECT id, order_id FROM public.order_pick_tasks WHERE warehouse_id = v_src_id
    LOOP
      SELECT id INTO v_existing_pick
      FROM public.order_pick_tasks
      WHERE order_id = v_pick.order_id AND warehouse_id = v_dst_id
      LIMIT 1;

      IF v_existing_pick IS NOT NULL THEN
        UPDATE public.order_pick_items SET pick_task_id = v_existing_pick WHERE pick_task_id = v_pick.id;
        DELETE FROM public.order_pick_tasks WHERE id = v_pick.id;
      ELSE
        UPDATE public.order_pick_tasks SET warehouse_id = v_dst_id WHERE id = v_pick.id;
      END IF;
    END LOOP;

    -- If v_src_id belonged to a non-operating town without a hub shop, mark it inactive
    -- (do NOT delete a row that represents another town unless it has no town_id).
    IF EXISTS (SELECT 1 FROM public.warehouses WHERE id = v_src_id AND town_id IS NULL) THEN
      DELETE FROM public.warehouses WHERE id = v_src_id;
    ELSE
      UPDATE public.warehouses
      SET is_central = false,
          is_operational = EXISTS (
            SELECT 1 FROM public.shops s
            WHERE s.id = public.warehouses.hub_shop_id AND s.is_hub = true AND s.deleted_at IS NULL
          ),
          updated_at = now()
      WHERE id = v_src_id;
    END IF;
  END IF;

  -- 1c. Merge any remaining duplicate warehouses sharing the same town_id.
  FOR v_dup IN
    SELECT w.id AS dup_id, canon.id AS canon_id
    FROM public.warehouses w
    JOIN LATERAL (
      SELECT c.id
      FROM public.warehouses c
      WHERE c.town_id = w.town_id
      ORDER BY (c.hub_shop_id IS NOT NULL) DESC,
               c.is_operational DESC,
               c.is_central ASC,
               c.created_at ASC
      LIMIT 1
    ) canon ON true
    WHERE w.town_id IS NOT NULL
      AND w.id <> canon.id
  LOOP
    INSERT INTO public.inventory (
      warehouse_id, variant_id, physical_qty, reserved_qty, damaged_qty, expired_qty,
      min_stock_threshold, target_stock_level, updated_at
    )
    SELECT
      v_dup.canon_id, i.variant_id, i.physical_qty, i.reserved_qty, i.damaged_qty, i.expired_qty,
      i.min_stock_threshold, i.target_stock_level, now()
    FROM public.inventory i
    WHERE i.warehouse_id = v_dup.dup_id
    ON CONFLICT (warehouse_id, variant_id) DO UPDATE SET
      physical_qty = public.inventory.physical_qty + EXCLUDED.physical_qty,
      reserved_qty = public.inventory.reserved_qty + EXCLUDED.reserved_qty,
      damaged_qty = public.inventory.damaged_qty + EXCLUDED.damaged_qty,
      expired_qty = public.inventory.expired_qty + EXCLUDED.expired_qty,
      min_stock_threshold = GREATEST(public.inventory.min_stock_threshold, EXCLUDED.min_stock_threshold),
      target_stock_level = GREATEST(public.inventory.target_stock_level, EXCLUDED.target_stock_level),
      updated_at = now();

    INSERT INTO public.inventory_batches (
      warehouse_id, variant_id, batch_number, expiry_date, received_qty, remaining_qty, created_at
    )
    SELECT
      v_dup.canon_id, b.variant_id, b.batch_number, b.expiry_date, b.received_qty, b.remaining_qty, b.created_at
    FROM public.inventory_batches b
    WHERE b.warehouse_id = v_dup.dup_id
    ON CONFLICT (warehouse_id, variant_id, batch_number) DO UPDATE SET
      received_qty = public.inventory_batches.received_qty + EXCLUDED.received_qty,
      remaining_qty = public.inventory_batches.remaining_qty + EXCLUDED.remaining_qty,
      expiry_date = COALESCE(public.inventory_batches.expiry_date, EXCLUDED.expiry_date);

    UPDATE public.inventory_reservations SET warehouse_id = v_dup.canon_id WHERE warehouse_id = v_dup.dup_id;
    UPDATE public.stock_movements SET warehouse_id = v_dup.canon_id WHERE warehouse_id = v_dup.dup_id;
    UPDATE public.order_fulfillments SET warehouse_id = v_dup.canon_id WHERE warehouse_id = v_dup.dup_id;
    UPDATE public.stock_counts SET warehouse_id = v_dup.canon_id WHERE warehouse_id = v_dup.dup_id;

    FOR v_pick IN SELECT id, order_id FROM public.order_pick_tasks WHERE warehouse_id = v_dup.dup_id
    LOOP
      SELECT id INTO v_existing_pick
      FROM public.order_pick_tasks
      WHERE order_id = v_pick.order_id AND warehouse_id = v_dup.canon_id
      LIMIT 1;

      IF v_existing_pick IS NOT NULL THEN
        UPDATE public.order_pick_items SET pick_task_id = v_existing_pick WHERE pick_task_id = v_pick.id;
        DELETE FROM public.order_pick_tasks WHERE id = v_pick.id;
      ELSE
        UPDATE public.order_pick_tasks SET warehouse_id = v_dup.canon_id WHERE id = v_pick.id;
      END IF;
    END LOOP;

    DELETE FROM public.inventory WHERE warehouse_id = v_dup.dup_id;
    DELETE FROM public.inventory_batches WHERE warehouse_id = v_dup.dup_id;
    DELETE FROM public.warehouses WHERE id = v_dup.dup_id;
  END LOOP;

  -- Remove any remaining orphaned warehouses with no town_id.
  DELETE FROM public.warehouses WHERE town_id IS NULL;

  -- Disable the legacy cross-town central flag on every warehouse.
  UPDATE public.warehouses SET is_central = false WHERE is_central = true;
END $$;

-- 2. Enforce strictly ONE warehouse per town in PostgreSQL.
DROP INDEX IF EXISTS public.one_hub_warehouse_per_town;
ALTER TABLE public.warehouses
  ALTER COLUMN town_id SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS one_warehouse_per_town
  ON public.warehouses (town_id);

-- 3. Helper RPC to resolve a town's single warehouse ID.
CREATE OR REPLACE FUNCTION public.get_town_warehouse_id(p_town_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id
  FROM public.warehouses
  WHERE town_id = p_town_id
  LIMIT 1;
$$;
GRANT EXECUTE ON FUNCTION public.get_town_warehouse_id(UUID) TO authenticated;

-- 4. Single authoritative inventory -> storefront listing mirror trigger,
--    strictly scoped to the listing's own town warehouse.
DROP TRIGGER IF EXISTS trg_sync_inventory_to_listing ON public.inventory;

CREATE OR REPLACE FUNCTION public.mirror_inventory_to_listing()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_listing_id UUID;
  v_listing_town UUID;
  v_wh_town UUID;
  v_total INT;
BEGIN
  SELECT w.town_id INTO v_wh_town
  FROM public.warehouses w
  WHERE w.id = NEW.warehouse_id;

  SELECT p.legacy_listing_id, l.town_id
    INTO v_listing_id, v_listing_town
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id
  JOIN public.listings l ON l.id = p.legacy_listing_id
  WHERE pv.id = NEW.variant_id;

  IF v_listing_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Never let another town's warehouse overwrite this listing's stock.
  IF v_wh_town IS DISTINCT FROM v_listing_town THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(SUM(i.available_qty), 0)
    INTO v_total
  FROM public.inventory i
  JOIN public.warehouses w ON w.id = i.warehouse_id
  JOIN public.product_variants pv ON pv.id = i.variant_id
  JOIN public.products p ON p.id = pv.product_id
  WHERE p.legacy_listing_id = v_listing_id
    AND pv.is_active = true
    AND w.town_id = v_listing_town;

  UPDATE public.listings
     SET stock_qty = GREATEST(v_total, 0),
         updated_at = now()
   WHERE id = v_listing_id
     AND stock_qty IS DISTINCT FROM GREATEST(v_total, 0);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mirror_inventory_to_listing ON public.inventory;
CREATE TRIGGER trg_mirror_inventory_to_listing
AFTER INSERT OR UPDATE ON public.inventory
FOR EACH ROW EXECUTE FUNCTION public.mirror_inventory_to_listing();

-- 5. Keep create_order_atomic_v2 strictly scoped to the town's single warehouse
--    and pick an active variant with stock in that warehouse (not just oldest).
CREATE OR REPLACE FUNCTION public.create_order_atomic_v2(
  p_town_id UUID,
  p_primary_shop_id UUID,
  p_payment_method public.payment_method,
  p_delivery_address TEXT,
  p_delivery_lat DOUBLE PRECISION,
  p_delivery_lng DOUBLE PRECISION,
  p_buyer_phone TEXT,
  p_items JSONB,
  p_notes TEXT DEFAULT NULL,
  p_coupon_code TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_buyer_id UUID;
  v_now_ist TIME;
  v_start_ist TIME := '07:00'::time;
  v_end_ist TIME := '19:00'::time;
  v_radius_meters INT := 5000;
  v_hub_open BOOLEAN := true;
  v_is_hub BOOLEAN := false;
  v_delivery_fee_paise BIGINT := 2000;
  v_min_order_paise BIGINT := 20000;
  v_cod_max_paise BIGINT := 200000;
  v_sla_seconds INT := 300;
  v_town RECORD;
  v_warehouse RECORD;
  v_delivery_geog GEOGRAPHY;
  v_subtotal_paise BIGINT := 0;
  v_discount_paise BIGINT := 0;
  v_total_paise BIGINT := 0;
  v_order_id UUID;
  v_order_number TEXT;
  v_grocery_fulfillment_id UUID;
  v_restaurant_fulfillments JSONB := '{}'::jsonb;
  v_item JSONB;
  v_listing RECORD;
  v_variant_id UUID;
  v_shop_id UUID;
  v_qty INT;
  v_unit_price BIGINT;
  v_line_total BIGINT;
  v_service_slug TEXT;
  v_fulfillment_id UUID;
  v_has_grocery BOOLEAN := false;
  v_has_food BOOLEAN := false;
BEGIN
  v_buyer_id := auth.uid();
  IF v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  -- Load central platform settings
  SELECT COALESCE((SELECT (value #>> '{}')::time FROM public.platform_settings WHERE key = 'service_start_ist'), '07:00'::time) INTO v_start_ist;
  SELECT COALESCE((SELECT (value #>> '{}')::time FROM public.platform_settings WHERE key = 'service_end_ist'), '19:00'::time) INTO v_end_ist;
  SELECT COALESCE((SELECT (value)::int FROM public.platform_settings WHERE key = 'service_radius_meters'), 5000) INTO v_radius_meters;
  SELECT COALESCE((SELECT (value)::bigint FROM public.platform_settings WHERE key = 'delivery_fee_paise'), 2000) INTO v_delivery_fee_paise;
  SELECT COALESCE((SELECT (value)::bigint FROM public.platform_settings WHERE key = 'min_order_paise'), 20000) INTO v_min_order_paise;
  SELECT COALESCE((SELECT (value)::bigint FROM public.platform_settings WHERE key = 'cod_max_paise'), 200000) INTO v_cod_max_paise;
  SELECT COALESCE((SELECT (value)::int FROM public.platform_settings WHERE key = 'restaurant_sla_seconds'), 300) INTO v_sla_seconds;

  -- Hub overrides (per-town shop) take precedence over platform defaults
  IF p_primary_shop_id IS NOT NULL THEN
    SELECT s.delivery_radius_meters, s.opens_at, s.closes_at, s.is_open, true
      INTO v_radius_meters, v_start_ist, v_end_ist, v_hub_open, v_is_hub
      FROM public.shops s
     WHERE s.id = p_primary_shop_id AND s.is_hub = true;
  END IF;

  -- Enforce operating hours (7am-7pm IST) unless SUPER_ADMIN testing override
  v_now_ist := (now() AT TIME ZONE 'Asia/Kolkata')::time;
  IF (v_now_ist < v_start_ist OR v_now_ist > v_end_ist)
     AND NOT public.has_role('SUPER_ADMIN') THEN
    RAISE EXCEPTION 'OoruLo operates daily between % and % IST', to_char(v_start_ist, 'HH24:MI'), to_char(v_end_ist, 'HH24:MI')
      USING ERRCODE = 'P0007';
  END IF;

  IF NOT v_hub_open THEN
    RAISE EXCEPTION 'OoruLo is temporarily unavailable' USING ERRCODE = 'P0018';
  END IF;

  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Cart cannot be empty' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_town FROM public.towns WHERE id = p_town_id AND is_launched = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected town is not currently active' USING ERRCODE = 'P0004';
  END IF;

  -- Strictly resolve the single warehouse belonging to this town (no cross-town fallback).
  SELECT * INTO v_warehouse
  FROM public.warehouses
  WHERE town_id = p_town_id AND is_operational = true
  LIMIT 1;

  v_delivery_geog := ST_SetSRID(ST_MakePoint(p_delivery_lng, p_delivery_lat), 4326)::geography;

  -- Enforce serviceability radius from warehouse (or town center fallback)
  IF v_warehouse.location IS NOT NULL THEN
    IF NOT ST_DWithin(v_warehouse.location, v_delivery_geog, v_radius_meters) THEN
      RAISE EXCEPTION 'Delivery address is outside our % km service area', round(v_radius_meters / 1000.0, 1)
        USING ERRCODE = 'P0005';
    END IF;
  ELSIF v_town.center IS NOT NULL THEN
    IF NOT ST_DWithin(v_town.center, v_delivery_geog, v_radius_meters) THEN
      RAISE EXCEPTION 'Delivery address is outside our % km service area', round(v_radius_meters / 1000.0, 1)
        USING ERRCODE = 'P0005';
    END IF;
  END IF;

  -- Pre-validate items & calculate authoritative subtotal
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := COALESCE((v_item->>'qty')::int, 0);
    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'Item quantity must be greater than zero' USING ERRCODE = 'P0002';
    END IF;

    SELECT * INTO v_listing
    FROM public.listings
    WHERE id = (v_item->>'listing_id')::uuid AND is_available = true;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'One or more items are no longer available' USING ERRCODE = 'P0003';
    END IF;

    IF v_is_hub AND v_listing.shop_id <> p_primary_shop_id THEN
      RAISE EXCEPTION 'One or more items are not sold by OoruLo' USING ERRCODE = 'P0003';
    END IF;

    v_unit_price := v_listing.price_paise;
    v_subtotal_paise := v_subtotal_paise + (v_unit_price * v_qty);
  END LOOP;

  IF v_subtotal_paise < v_min_order_paise THEN
    RAISE EXCEPTION 'Minimum order value is Rs %', round(v_min_order_paise / 100.0, 0)
      USING ERRCODE = 'P0002';
  END IF;

  v_total_paise := GREATEST(0, v_subtotal_paise - v_discount_paise) + v_delivery_fee_paise;

  IF p_payment_method = 'COD' AND v_total_paise > v_cod_max_paise THEN
    RAISE EXCEPTION 'Cash on Delivery is capped at Rs %', round(v_cod_max_paise / 100.0, 0)
      USING ERRCODE = 'P0006';
  END IF;

  v_order_number := 'ORD-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));

  INSERT INTO public.orders (
    order_number, town_id, buyer_id, shop_id, status, payment_method, payment_status,
    subtotal_paise, delivery_fee_paise, commission_paise, total_paise,
    delivery_address, delivery_location, buyer_phone, notes
  ) VALUES (
    v_order_number, p_town_id, v_buyer_id, p_primary_shop_id, 'PENDING', p_payment_method, 'UNPAID',
    v_subtotal_paise, v_delivery_fee_paise, 0, v_total_paise,
    p_delivery_address, v_delivery_geog, p_buyer_phone, p_notes
  )
  RETURNING id INTO v_order_id;

  DELETE FROM public.order_fulfillments WHERE order_id = v_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := (v_item->>'qty')::int;
    SELECT * INTO v_listing FROM public.listings WHERE id = (v_item->>'listing_id')::uuid;
    v_service_slug := COALESCE(NULLIF(v_item->>'service_slug', ''), CASE WHEN v_listing.category ILIKE '%food%' OR v_listing.category ILIKE '%restaurant%' THEN 'food' ELSE 'grocery' END);
    v_shop_id := COALESCE(NULLIF(v_item->>'shop_id', '')::uuid, v_listing.shop_id);
    IF v_is_hub THEN
      v_shop_id := p_primary_shop_id;
    END IF;

    v_variant_id := NULL;

    IF v_service_slug = 'food' THEN
      v_has_food := true;
      IF NOT (v_restaurant_fulfillments ? v_shop_id::text) THEN
        INSERT INTO public.order_fulfillments (
          order_id, service_slug, leg_type, shop_id, delivery_mode, fulfillment_status, sla_expires_at
        ) VALUES (
          v_order_id, 'food', 'RESTAURANT_FOOD', v_shop_id, 'SEPARATE', 'PENDING',
          now() + make_interval(secs => v_sla_seconds)
        )
        RETURNING id INTO v_fulfillment_id;
        v_restaurant_fulfillments := v_restaurant_fulfillments || jsonb_build_object(v_shop_id::text, v_fulfillment_id::text);
      ELSE
        v_fulfillment_id := (v_restaurant_fulfillments->>v_shop_id::text)::uuid;
      END IF;
    ELSE
      v_has_grocery := true;
      IF v_grocery_fulfillment_id IS NULL THEN
        INSERT INTO public.order_fulfillments (
          order_id, service_slug, leg_type, warehouse_id, delivery_mode, fulfillment_status
        ) VALUES (
          v_order_id, 'grocery', 'GROCERY_WAREHOUSE', v_warehouse.id, 'CONSOLIDATED', 'PENDING'
        )
        RETURNING id INTO v_grocery_fulfillment_id;
      END IF;
      v_fulfillment_id := v_grocery_fulfillment_id;

      -- Pick an active variant with available inventory in this town's warehouse first.
      SELECT pv.id INTO v_variant_id
      FROM public.product_variants pv
      JOIN public.products p ON p.id = pv.product_id
      LEFT JOIN public.inventory i
        ON i.variant_id = pv.id AND i.warehouse_id = v_warehouse.id
      WHERE p.legacy_listing_id = v_listing.id
      ORDER BY
        (pv.is_active = true) DESC,
        (COALESCE(i.available_qty, 0) >= v_qty) DESC,
        (i.id IS NOT NULL) DESC,
        COALESCE(i.available_qty, 0) DESC,
        pv.created_at ASC
      LIMIT 1;

      IF v_variant_id IS NOT NULL AND v_warehouse.id IS NOT NULL THEN
        PERFORM public.reserve_stock_atomic(v_warehouse.id, v_variant_id, v_qty, v_order_id);
      ELSIF v_listing.listing_type = 'PRODUCT' THEN
        UPDATE public.listings
        SET stock_qty = stock_qty - v_qty,
            is_available = (stock_qty - v_qty > 0)
        WHERE id = v_listing.id AND stock_qty >= v_qty;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'Insufficient stock for %', v_listing.title USING ERRCODE = 'P0003';
        END IF;
      END IF;
    END IF;

    INSERT INTO public.order_items (
      order_id, listing_id, listing_type, title_snapshot, unit_price_paise, qty, line_total_paise,
      shop_id, service_slug, variant_id, fulfillment_id
    ) VALUES (
      v_order_id, v_listing.id, v_listing.listing_type, v_listing.title, v_listing.price_paise, v_qty,
      v_listing.price_paise * v_qty, v_shop_id, v_service_slug, v_variant_id, v_fulfillment_id
    );
  END LOOP;

  RETURN jsonb_build_object(
    'id', v_order_id,
    'order_number', v_order_number,
    'subtotal_paise', v_subtotal_paise,
    'delivery_fee_paise', v_delivery_fee_paise,
    'total_paise', v_total_paise,
    'has_grocery_leg', v_has_grocery,
    'has_food_leg', v_has_food
  );
END;
$$;

-- 6. Scope get_to_buy_list strictly to the town's own warehouse (no is_central fallback).
CREATE OR REPLACE FUNCTION public.get_to_buy_list(p_town_id UUID DEFAULT NULL)
RETURNS TABLE (
  variant_id UUID,
  title TEXT,
  sku TEXT,
  warehouse_name TEXT,
  available_qty INT,
  low_stock_threshold INT,
  target_stock_level INT,
  suggested_qty INT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    i.variant_id,
    pv.variant_name,
    pv.sku,
    w.name,
    i.available_qty,
    i.min_stock_threshold,
    i.target_stock_level,
    GREATEST(i.target_stock_level - i.available_qty, 0)
  FROM public.inventory i
  JOIN public.product_variants pv ON pv.id = i.variant_id
  JOIN public.warehouses w ON w.id = i.warehouse_id
  WHERE pv.is_active = true
    AND i.available_qty <= i.min_stock_threshold
    AND i.target_stock_level > i.min_stock_threshold
    AND (p_town_id IS NULL OR w.town_id = p_town_id)
  ORDER BY (i.available_qty - i.min_stock_threshold) ASC, pv.variant_name ASC;
$$;

-- 7. Backfill storefront listings.stock_qty from each listing's own town warehouse.
UPDATE public.listings l
   SET stock_qty = s.total,
       updated_at = now()
  FROM (
    SELECT
      p.legacy_listing_id AS listing_id,
      w.town_id AS town_id,
      GREATEST(SUM(i.available_qty), 0)::int AS total
    FROM public.inventory i
    JOIN public.warehouses w ON w.id = i.warehouse_id
    JOIN public.product_variants pv ON pv.id = i.variant_id
    JOIN public.products p ON p.id = pv.product_id
    WHERE p.legacy_listing_id IS NOT NULL
      AND pv.is_active = true
    GROUP BY p.legacy_listing_id, w.town_id
  ) s
 WHERE l.id = s.listing_id
   AND l.town_id = s.town_id
   AND l.stock_qty IS DISTINCT FROM s.total;

NOTIFY pgrst, 'reload schema';
