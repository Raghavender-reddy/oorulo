-- ============================================================================
-- 046: Comprehensive P0/P1 Audit Remediation (Security, Order/Money Integrity,
--      Partner Restaurant Restoration, Coupon Application, Stock Sync, Indexes)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Fix admin_assign_rider crash (041 passed jsonb to enqueue_notification TEXT)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_assign_rider(p_order_id UUID, p_partner_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_partner public.delivery_partners%ROWTYPE;
  v_run_id UUID;
  v_fid UUID;
  v_seq INT := 1;
  v_pickup_label TEXT := 'Oorulo Hub';
  v_pickup_address TEXT := 'Oorulo Hub, Makthal, Telangana';
  v_pickup_lat DOUBLE PRECISION;
  v_pickup_lng DOUBLE PRECISION;
  v_drop_lat DOUBLE PRECISION;
  v_drop_lng DOUBLE PRECISION;
BEGIN
  IF NOT public.can_manage_orders() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;
  IF v_order.status IN ('DELIVERED', 'CANCELLED', 'PENDING') THEN
    RAISE EXCEPTION 'This order is not ready for a rider' USING ERRCODE = 'P0013';
  END IF;

  SELECT * INTO v_partner FROM public.delivery_partners WHERE id = p_partner_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rider not found' USING ERRCODE = 'P0004';
  END IF;

  SELECT
    COALESCE(NULLIF(s.name, ''), 'Oorulo Hub'),
    COALESCE(NULLIF(s.address_line, ''), 'Oorulo Hub, Makthal, Telangana'),
    CASE WHEN s.location IS NOT NULL THEN ST_Y(s.location::geometry) ELSE NULL END,
    CASE WHEN s.location IS NOT NULL THEN ST_X(s.location::geometry) ELSE NULL END
  INTO v_pickup_label, v_pickup_address, v_pickup_lat, v_pickup_lng
  FROM public.shops s
  WHERE s.id = v_order.shop_id;

  IF v_pickup_lat IS NULL OR v_pickup_lng IS NULL THEN
    SELECT
      CASE WHEN t.center IS NOT NULL THEN ST_Y(t.center::geometry) ELSE NULL END,
      CASE WHEN t.center IS NOT NULL THEN ST_X(t.center::geometry) ELSE NULL END
    INTO v_pickup_lat, v_pickup_lng
    FROM public.towns t
    WHERE t.id = v_order.town_id;
  END IF;

  IF v_order.delivery_location IS NOT NULL THEN
    v_drop_lat := ST_Y(v_order.delivery_location::geometry);
    v_drop_lng := ST_X(v_order.delivery_location::geometry);
  END IF;

  INSERT INTO public.delivery_runs (delivery_partner_id, town_id, run_mode, status)
  VALUES (p_partner_id, v_order.town_id, 'SEPARATE', 'ASSIGNED')
  RETURNING id INTO v_run_id;

  INSERT INTO public.delivery_stops (run_id, stop_sequence, stop_type, label, address, lat, lng)
  VALUES (v_run_id, v_seq, 'PICKUP', v_pickup_label, v_pickup_address, v_pickup_lat, v_pickup_lng);
  v_seq := v_seq + 1;

  FOR v_fid IN
    SELECT f.id FROM public.order_fulfillments f
    WHERE f.order_id = p_order_id
      AND f.leg_type = 'GROCERY_WAREHOUSE'
      AND f.fulfillment_status IN ('PENDING', 'CONFIRMED', 'PICKING', 'PACKED', 'READY_FOR_PICKUP')
      AND NOT EXISTS (
        SELECT 1 FROM public.delivery_run_fulfillments d WHERE d.fulfillment_id = f.id AND d.is_active
      )
  LOOP
    INSERT INTO public.delivery_run_fulfillments (run_id, fulfillment_id, is_active)
    VALUES (v_run_id, v_fid, true);

    INSERT INTO public.delivery_stops (run_id, fulfillment_id, stop_sequence, stop_type, label, address, lat, lng)
    VALUES (v_run_id, v_fid, v_seq, 'DROP', v_order.order_number, v_order.delivery_address, v_drop_lat, v_drop_lng);
    v_seq := v_seq + 1;

    UPDATE public.order_fulfillments
    SET fulfillment_status = 'OUT_FOR_DELIVERY', updated_at = now()
    WHERE id = v_fid;
  END LOOP;

  IF v_seq = 2 THEN
    DELETE FROM public.delivery_runs WHERE id = v_run_id;
    RAISE EXCEPTION 'No grocery delivery is waiting for a rider on this order' USING ERRCODE = 'P0004';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, town_id, metadata)
  VALUES (auth.uid(), 'RIDER_ASSIGNED_MANUAL', 'order', p_order_id::text, v_order.town_id,
          jsonb_build_object('partner_id', p_partner_id, 'run_id', v_run_id));

  PERFORM public.enqueue_notification(
    v_partner.user_id,
    'New delivery assigned',
    'Order ' || v_order.order_number || ' is assigned to you.',
    'DELIVERY',
    p_order_id::text
  );
  PERFORM public.enqueue_notification(
    v_order.buyer_id,
    'Out for delivery',
    'Your order ' || v_order.order_number || ' is on the way.',
    'ORDER',
    p_order_id::text
  );

  RETURN v_run_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_assign_rider(UUID, UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Fix create_order_atomic_v2:
--    - Restore partner restaurant ordering (clobbered by 037 over 016)
--    - Validate & apply p_coupon_code (+ increment used_count & redemption row)
--    - Derive service_slug and shop_id from DB (NEVER trust client JSON)
--    - Fix NULL hub overwrite when p_primary_shop_id is not a hub
--    - Enforce deleted_at IS NULL, town_id = p_town_id, and FOR UPDATE lock
--    - Reject NULL delivery lat/lng
--    - Clean up orphan placeholder order_pick_tasks created by insert trigger
--    - Sync payments.amount_paise when coupon discount applies
-- ----------------------------------------------------------------------------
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
  v_free_delivery_above_paise BIGINT := 0;
  v_min_order_paise BIGINT := 20000;
  v_cod_max_paise BIGINT := 200000;
  v_sla_seconds INT := 300;
  v_town RECORD;
  v_warehouse RECORD;
  v_shop RECORD;
  v_delivery_geog GEOGRAPHY;
  v_subtotal_paise BIGINT := 0;
  v_discount_paise BIGINT := 0;
  v_coupon_id UUID := NULL;
  v_coupon_res JSONB;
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
  v_service_slug TEXT;
  v_fulfillment_id UUID;
  v_has_grocery BOOLEAN := false;
  v_has_food BOOLEAN := false;
  v_is_restaurant BOOLEAN := false;
BEGIN
  v_buyer_id := auth.uid();
  IF v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_delivery_lat IS NULL OR p_delivery_lng IS NULL THEN
    RAISE EXCEPTION 'Valid delivery coordinates are required' USING ERRCODE = 'P0002';
  END IF;

  SELECT COALESCE((SELECT (value #>> '{}')::time FROM public.platform_settings WHERE key = 'service_start_ist'), '07:00'::time) INTO v_start_ist;
  SELECT COALESCE((SELECT (value #>> '{}')::time FROM public.platform_settings WHERE key = 'service_end_ist'), '19:00'::time) INTO v_end_ist;
  SELECT COALESCE((SELECT (value)::int FROM public.platform_settings WHERE key = 'service_radius_meters'), 5000) INTO v_radius_meters;
  SELECT COALESCE((SELECT (value)::bigint FROM public.platform_settings WHERE key = 'delivery_fee_paise'), 2000) INTO v_delivery_fee_paise;
  SELECT COALESCE((SELECT (value)::bigint FROM public.platform_settings WHERE key = 'min_order_paise'), 20000) INTO v_min_order_paise;
  SELECT COALESCE((SELECT (value)::bigint FROM public.platform_settings WHERE key = 'cod_max_paise'), 200000) INTO v_cod_max_paise;
  SELECT COALESCE((SELECT (value)::int FROM public.platform_settings WHERE key = 'restaurant_sla_seconds'), 300) INTO v_sla_seconds;

  IF p_primary_shop_id IS NOT NULL THEN
    SELECT s.delivery_radius_meters, s.opens_at, s.closes_at, s.is_open, s.is_hub
      INTO v_shop
      FROM public.shops s
     WHERE s.id = p_primary_shop_id AND s.is_hub = true AND s.deleted_at IS NULL;
    IF FOUND THEN
      v_radius_meters := COALESCE(v_shop.delivery_radius_meters, v_radius_meters);
      v_start_ist := COALESCE(v_shop.opens_at, v_start_ist);
      v_end_ist := COALESCE(v_shop.closes_at, v_end_ist);
      v_hub_open := COALESCE(v_shop.is_open, true);
      v_is_hub := true;
    END IF;
  END IF;

  v_now_ist := (now() AT TIME ZONE 'Asia/Kolkata')::time;
  IF (v_now_ist < v_start_ist OR v_now_ist > v_end_ist)
     AND NOT public.has_role('SUPER_ADMIN') THEN
    RAISE EXCEPTION 'Oorulo operates daily between % and % IST', to_char(v_start_ist, 'HH24:MI'), to_char(v_end_ist, 'HH24:MI')
      USING ERRCODE = 'P0007';
  END IF;

  IF NOT v_hub_open THEN
    RAISE EXCEPTION 'Oorulo is temporarily unavailable' USING ERRCODE = 'P0018';
  END IF;

  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Cart cannot be empty' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_town FROM public.towns WHERE id = p_town_id AND is_launched = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected town is not currently active' USING ERRCODE = 'P0004';
  END IF;

  v_free_delivery_above_paise := COALESCE(v_town.free_delivery_above_paise, 0);

  SELECT * INTO v_warehouse
  FROM public.warehouses
  WHERE town_id = p_town_id AND is_operational = true
  LIMIT 1;

  v_delivery_geog := ST_SetSRID(ST_MakePoint(p_delivery_lng, p_delivery_lat), 4326)::geography;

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

  -- Pre-validate & lock all listings strictly within this town (Hub Groceries + Partner Restaurants).
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := COALESCE((v_item->>'qty')::int, 0);
    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'Item quantity must be greater than zero' USING ERRCODE = 'P0002';
    END IF;

    SELECT l.*, s.is_hub AS shop_is_hub, s.category AS shop_category, s.is_open AS shop_is_open
      INTO v_listing
      FROM public.listings l
      JOIN public.shops s ON s.id = l.shop_id AND s.deleted_at IS NULL
     WHERE l.id = (v_item->>'listing_id')::uuid
       AND l.town_id = p_town_id
       AND l.is_available = true
       AND l.deleted_at IS NULL
     FOR UPDATE OF l;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'One or more items are no longer available' USING ERRCODE = 'P0003';
    END IF;

    v_is_restaurant := (
      COALESCE(v_listing.shop_is_hub, false) = false
      AND (
        COALESCE(v_listing.shop_category, '') ILIKE '%restaurant%'
        OR COALESCE(v_listing.shop_category, '') ILIKE '%food%'
        OR COALESCE(v_listing.shop_category, '') ILIKE '%kitchen%'
        OR COALESCE(v_listing.shop_category, '') ILIKE '%bakery%'
        OR COALESCE(v_listing.shop_category, '') ILIKE '%cafe%'
        OR COALESCE(v_listing.shop_category, '') ILIKE '%tiffin%'
        OR v_listing.listing_type = 'SERVICE'
      )
    );

    IF v_is_hub AND v_listing.shop_id <> p_primary_shop_id AND NOT v_is_restaurant THEN
      RAISE EXCEPTION 'One or more items are not sold by Oorulo or a partner restaurant' USING ERRCODE = 'P0003';
    END IF;

    IF v_is_restaurant AND COALESCE(v_listing.shop_is_open, true) = false THEN
      RAISE EXCEPTION 'Partner restaurant is currently closed' USING ERRCODE = 'P0018';
    END IF;

    v_unit_price := v_listing.price_paise;
    v_subtotal_paise := v_subtotal_paise + (v_unit_price * v_qty);
  END LOOP;

  IF v_subtotal_paise < v_min_order_paise THEN
    RAISE EXCEPTION 'Minimum order value is Rs %', round(v_min_order_paise / 100.0, 0)
      USING ERRCODE = 'P0002';
  END IF;

  -- Apply free delivery threshold if configured.
  IF v_free_delivery_above_paise > 0 AND v_subtotal_paise >= v_free_delivery_above_paise THEN
    v_delivery_fee_paise := 0;
  END IF;

  -- Validate & compute coupon discount server-side.
  IF p_coupon_code IS NOT NULL AND trim(p_coupon_code) <> '' THEN
    v_coupon_res := public.validate_coupon_atomic(trim(p_coupon_code), v_subtotal_paise);
    IF NOT COALESCE((v_coupon_res->>'valid')::boolean, false) THEN
      RAISE EXCEPTION '%', COALESCE(v_coupon_res->>'reason', 'Invalid coupon code')
        USING ERRCODE = 'P0002';
    END IF;
    v_discount_paise := LEAST(COALESCE((v_coupon_res->>'discount_paise')::bigint, 0), v_subtotal_paise);
    v_coupon_id := NULLIF(v_coupon_res->>'coupon_id', '')::uuid;
  END IF;

  v_total_paise := GREATEST(0, v_subtotal_paise - v_discount_paise) + v_delivery_fee_paise;

  IF p_payment_method = 'COD' AND v_total_paise > v_cod_max_paise THEN
    RAISE EXCEPTION 'Cash on Delivery is capped at Rs %', round(v_cod_max_paise / 100.0, 0)
      USING ERRCODE = 'P0006';
  END IF;

  v_order_number := 'ORD-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));

  INSERT INTO public.orders (
    order_number, town_id, buyer_id, shop_id, status, payment_method, payment_status,
    subtotal_paise, delivery_fee_paise, discount_paise, commission_paise, total_paise,
    delivery_address, delivery_location, buyer_phone, notes
  ) VALUES (
    v_order_number, p_town_id, v_buyer_id, p_primary_shop_id, 'PENDING', p_payment_method, 'UNPAID',
    v_subtotal_paise, v_delivery_fee_paise, v_discount_paise, 0, v_total_paise,
    p_delivery_address, v_delivery_geog, p_buyer_phone, p_notes
  )
  RETURNING id INTO v_order_id;

  -- Remove placeholder fulfillment & pick task inserted by trg_order_propagate_ops_finance (008).
  DELETE FROM public.order_fulfillments WHERE order_id = v_order_id;
  IF v_warehouse.id IS NOT NULL THEN
    DELETE FROM public.order_pick_tasks WHERE order_id = v_order_id AND warehouse_id <> v_warehouse.id;
  END IF;

  IF v_coupon_id IS NOT NULL THEN
    UPDATE public.coupons SET used_count = used_count + 1 WHERE id = v_coupon_id;
    INSERT INTO public.coupon_redemptions (coupon_id, user_id, order_id, discount_paise)
    VALUES (v_coupon_id, v_buyer_id, v_order_id, v_discount_paise);
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := (v_item->>'qty')::int;
    SELECT l.*, s.is_hub AS shop_is_hub, s.category AS shop_category
      INTO v_listing
      FROM public.listings l
      JOIN public.shops s ON s.id = l.shop_id
     WHERE l.id = (v_item->>'listing_id')::uuid;

    -- Derive service_slug & shop_id exclusively from DB (never trust client JSON).
    v_is_restaurant := (
      COALESCE(v_listing.shop_is_hub, false) = false
      AND (
        COALESCE(v_listing.shop_category, '') ILIKE '%restaurant%'
        OR COALESCE(v_listing.shop_category, '') ILIKE '%food%'
        OR COALESCE(v_listing.shop_category, '') ILIKE '%kitchen%'
        OR COALESCE(v_listing.shop_category, '') ILIKE '%bakery%'
        OR COALESCE(v_listing.shop_category, '') ILIKE '%cafe%'
        OR COALESCE(v_listing.shop_category, '') ILIKE '%tiffin%'
        OR v_listing.listing_type = 'SERVICE'
      )
    );
    v_service_slug := CASE WHEN v_is_restaurant THEN 'food' ELSE 'grocery' END;
    v_shop_id := v_listing.shop_id;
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

  -- If this order is food-only, remove the unused placeholder grocery pick task.
  IF NOT v_has_grocery THEN
    DELETE FROM public.order_pick_tasks WHERE order_id = v_order_id;
  END IF;

  RETURN jsonb_build_object(
    'id', v_order_id,
    'order_number', v_order_number,
    'subtotal_paise', v_subtotal_paise,
    'discount_paise', v_discount_paise,
    'delivery_fee_paise', v_delivery_fee_paise,
    'total_paise', v_total_paise,
    'has_grocery_leg', v_has_grocery,
    'has_food_leg', v_has_food
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Fix offer_discounts (town-scoped) & create_order_v5 (sync payments.amount_paise)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.offer_discounts_for_town(p_items JSONB, p_town_id UUID)
RETURNS TABLE (item_discount_paise BIGINT, cart_discount_paise BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_item JSONB;
  v_listing RECORD;
  v_qty INT;
  v_unit BIGINT;
  v_best BIGINT;
  v_items BIGINT := 0;
  v_subtotal BIGINT := 0;
  v_cart BIGINT := 0;
  o RECORD;
BEGIN
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := COALESCE((v_item->>'qty')::int, 0);
    SELECT l.id, l.price_paise, lower(trim(l.category)) AS cat INTO v_listing
      FROM public.listings l
     WHERE l.id = (v_item->>'listing_id')::uuid
       AND (p_town_id IS NULL OR l.town_id = p_town_id);
    IF NOT FOUND OR v_qty <= 0 THEN CONTINUE; END IF;
    v_subtotal := v_subtotal + v_listing.price_paise * v_qty;

    v_best := 0;
    FOR o IN
      SELECT lo.kind, lo.value FROM public.live_offers(p_town_id) lo
      WHERE lo.kind IN ('PERCENT_OFF', 'AMOUNT_OFF')
        AND (v_listing.id = ANY(lo.listing_ids) OR v_listing.cat = ANY(lo.category_terms))
    LOOP
      v_unit := CASE o.kind
        WHEN 'PERCENT_OFF' THEN floor(v_listing.price_paise * LEAST(GREATEST(o.value, 0), 100) / 100.0)::bigint
        ELSE LEAST(GREATEST(o.value::bigint, 0), v_listing.price_paise) END;
      v_best := GREATEST(v_best, v_unit);
    END LOOP;
    v_items := v_items + v_best * v_qty;
  END LOOP;

  FOR o IN
    SELECT lo.kind, lo.value, lo.min_cart_paise FROM public.live_offers(p_town_id) lo
    WHERE lo.kind IN ('CART_PERCENT', 'CART_AMOUNT')
  LOOP
    IF (v_subtotal - v_items) >= o.min_cart_paise THEN
      v_cart := GREATEST(v_cart, CASE o.kind
        WHEN 'CART_PERCENT' THEN floor((v_subtotal - v_items) * LEAST(GREATEST(o.value, 0), 100) / 100.0)::bigint
        ELSE LEAST(GREATEST(o.value::bigint, 0), v_subtotal - v_items) END);
    END IF;
  END LOOP;

  item_discount_paise := v_items;
  cart_discount_paise := v_cart;
  RETURN NEXT;
END;
$$;
GRANT EXECUTE ON FUNCTION public.offer_discounts_for_town(JSONB, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_order_v5(
  p_town_id UUID,
  p_payment_method public.payment_method,
  p_device_lat DOUBLE PRECISION,
  p_device_lng DOUBLE PRECISION,
  p_device_accuracy_m DOUBLE PRECISION,
  p_drop_lat DOUBLE PRECISION,
  p_drop_lng DOUBLE PRECISION,
  p_delivery_address TEXT,
  p_buyer_phone TEXT,
  p_items JSONB,
  p_notes TEXT DEFAULT NULL,
  p_coupon_code TEXT DEFAULT NULL,
  p_address_id UUID DEFAULT NULL,
  p_service_slot TEXT DEFAULT NULL,
  p_receiver_name TEXT DEFAULT NULL,
  p_receiver_phone TEXT DEFAULT NULL,
  p_idempotency_key UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_result JSONB;
  v_order_id UUID;
  v_item BIGINT;
  v_cart BIGINT;
  v_offer_discount BIGINT;
  v_existing_discount BIGINT;
  v_combined_discount BIGINT;
  v_total BIGINT;
  v_subtotal BIGINT;
BEGIN
  v_result := public.create_order_v4(
    p_town_id, p_payment_method, p_device_lat, p_device_lng, p_device_accuracy_m,
    p_drop_lat, p_drop_lng, p_delivery_address, p_buyer_phone, p_items,
    p_notes, p_coupon_code, p_address_id, p_service_slot, p_receiver_name, p_receiver_phone,
    p_idempotency_key
  );
  IF COALESCE((v_result->>'duplicate')::boolean, false) THEN
    RETURN v_result;
  END IF;
  v_order_id := (v_result->>'id')::uuid;
  v_subtotal := (v_result->>'subtotal_paise')::bigint;

  SELECT d.item_discount_paise, d.cart_discount_paise
    INTO v_item, v_cart
    FROM public.offer_discounts_for_town(p_items, p_town_id) d;
  v_offer_discount := COALESCE(v_item, 0) + COALESCE(v_cart, 0);

  SELECT COALESCE(discount_paise, 0) INTO v_existing_discount
    FROM public.orders WHERE id = v_order_id;
  v_combined_discount := LEAST(v_existing_discount + v_offer_discount, v_subtotal);

  UPDATE public.orders
     SET discount_paise = v_combined_discount,
         total_paise = GREATEST(0, v_subtotal - v_combined_discount) + delivery_fee_paise
   WHERE id = v_order_id
   RETURNING total_paise INTO v_total;

  -- Keep payments table in sync with the final discounted order total.
  UPDATE public.payments
     SET amount_paise = v_total
   WHERE order_id = v_order_id AND status IN ('PENDING', 'UNPAID');

  RETURN v_result || jsonb_build_object('total_paise', v_total, 'discount_paise', v_combined_discount);
END;
$$;
GRANT EXECUTE ON FUNCTION public.create_order_v5(
  UUID, public.payment_method, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION,
  DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, JSONB, TEXT, TEXT, UUID, TEXT, TEXT, TEXT, UUID
) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Close phone-auth privilege escalation & password reset holes (030, 033, 034)
-- ----------------------------------------------------------------------------
-- 4a. admin_reset_password: also protect SUPER_ADMIN / ADMIN held via user_roles!
CREATE OR REPLACE FUNCTION public.admin_reset_password(p_user_id UUID, p_password TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions AS $$
BEGIN
  IF NOT public.can_manage_rules() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF p_password IS NULL OR length(p_password) < 6 THEN
    RAISE EXCEPTION 'Password must be at least 6 characters' USING ERRCODE = 'P0062';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id AND role = 'SUPER_ADMIN')
     OR EXISTS (SELECT 1 FROM public.town_admins WHERE user_id = p_user_id)
     OR EXISTS (
       SELECT 1 FROM public.user_roles ur
       JOIN public.roles r ON r.id = ur.role_id
       WHERE ur.user_id = p_user_id AND ur.is_active AND r.code IN ('SUPER_ADMIN', 'ADMIN')
     ) THEN
    RAISE EXCEPTION 'Admin passwords cannot be reset here' USING ERRCODE = '42501';
  END IF;
  UPDATE auth.users SET encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now() WHERE id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.log_audit_event('RESET_PASSWORD', 'user', p_user_id::text, NULL, '{}'::jsonb);
END;
$$;

-- 4b. admin_create_rider: refuse to overwrite passwords of customers or non-rider staff!
CREATE OR REPLACE FUNCTION public.admin_create_rider(
  p_phone TEXT, p_name TEXT, p_password TEXT,
  p_vehicle_type TEXT DEFAULT 'BIKE', p_vehicle_number TEXT DEFAULT NULL, p_town_id UUID DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions AS $$
DECLARE
  v_digits TEXT := right(regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g'), 10);
  v_user UUID;
  v_partner UUID;
BEGIN
  IF NOT public.can_manage_rules() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF p_vehicle_type NOT IN ('BIKE', 'SCOOTER', 'EV_VAN', 'CYCLE') THEN
    RAISE EXCEPTION 'Pick a vehicle type' USING ERRCODE = 'P0051';
  END IF;

  SELECT id INTO v_user FROM auth.users WHERE lower(email) = v_digits || '@staff.manaoori.app';

  IF v_user IS NOT NULL THEN
    -- Refuse if account belongs to a customer or another staff role instead of an existing/removed rider.
    IF NOT EXISTS (SELECT 1 FROM public.delivery_partners WHERE user_id = v_user) THEN
      RAISE EXCEPTION 'USER_EXISTS: this phone number belongs to an existing account' USING ERRCODE = 'P0063';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id = v_user AND ur.is_active AND r.code IN ('SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'FINANCE_MANAGER')
    ) THEN
      RAISE EXCEPTION 'USER_EXISTS: cannot overwrite password of a privileged staff account' USING ERRCODE = '42501';
    END IF;
    IF p_password IS NULL OR length(p_password) < 6 THEN
      RAISE EXCEPTION 'Password must be at least 6 characters' USING ERRCODE = 'P0062';
    END IF;
    IF EXISTS (SELECT 1 FROM public.delivery_partners dp
                 JOIN public.user_roles ur ON ur.user_id = dp.user_id AND ur.is_active
                 JOIN public.roles r ON r.id = ur.role_id AND r.code = 'DELIVERY_PARTNER'
                WHERE dp.user_id = v_user) THEN
      RAISE EXCEPTION 'USER_EXISTS: this phone number is already an active rider' USING ERRCODE = 'P0063';
    END IF;
    UPDATE auth.users
       SET encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now()
     WHERE id = v_user;
    IF p_name IS NOT NULL AND length(trim(p_name)) >= 2 THEN
      UPDATE public.profiles SET full_name = trim(p_name) WHERE id = v_user;
    END IF;
    v_partner := public.make_rider(v_user, p_vehicle_type, p_vehicle_number, p_town_id);
    UPDATE public.delivery_partners
       SET vehicle_type = p_vehicle_type,
           vehicle_number = NULLIF(trim(COALESCE(p_vehicle_number, '')), '')
     WHERE id = v_partner;
    PERFORM public.admin_set_rider_blocked(v_partner, false, NULL);
  ELSE
    v_user := public.create_phone_user(p_phone, p_name, p_password);
    v_partner := public.make_rider(v_user, p_vehicle_type, p_vehicle_number, p_town_id);
  END IF;

  PERFORM public.log_audit_event('CREATE_RIDER', 'delivery_partner', v_partner::text, p_town_id, '{}'::jsonb);
  RETURN v_partner;
END;
$$;

-- 4c. trg_claim_rider_invite: match ONLY verified auth email, NEVER self-editable profiles.phone!
CREATE OR REPLACE FUNCTION public.trg_claim_rider_invite()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email TEXT;
  inv RECORD;
BEGIN
  SELECT lower(email) INTO v_email FROM auth.users WHERE id = NEW.id AND email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT * INTO inv FROM public.rider_invites
   WHERE claimed_at IS NULL AND lower(email) = v_email
   ORDER BY created_at LIMIT 1;
  IF FOUND THEN
    PERFORM public.make_rider(NEW.id, inv.vehicle_type, inv.vehicle_number, inv.town_id);
    UPDATE public.rider_invites SET claimed_at = now() WHERE id = inv.id;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS claim_rider_invite ON public.profiles;
CREATE TRIGGER claim_rider_invite
  AFTER INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.trg_claim_rider_invite();

-- ----------------------------------------------------------------------------
-- 5. Fix RLS policies on refunds, order_ratings, notifications, user_roles, order_items
-- ----------------------------------------------------------------------------
-- refunds: prevent customers from self-approving/processing refunds!
DROP POLICY IF EXISTS "Refunds scoped access" ON public.refunds;
DROP POLICY IF EXISTS "refunds_select_scoped" ON public.refunds;
DROP POLICY IF EXISTS "refunds_insert_requested_only" ON public.refunds;
DROP POLICY IF EXISTS "refunds_update_finance_only" ON public.refunds;
CREATE POLICY "refunds_select_scoped" ON public.refunds
  FOR SELECT TO authenticated
  USING (
    requested_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = refunds.order_id AND o.buyer_id = auth.uid())
    OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'FINANCE_MANAGER', 'CUSTOMER_SUPPORT', 'OPERATIONS_MANAGER'])
  );
CREATE POLICY "refunds_insert_requested_only" ON public.refunds
  FOR INSERT TO authenticated
  WITH CHECK (
    status = 'REQUESTED'
    AND approved_by IS NULL
    AND (
      (requested_by = auth.uid() AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = refunds.order_id AND o.buyer_id = auth.uid()))
      OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'FINANCE_MANAGER', 'CUSTOMER_SUPPORT'])
    )
  );
CREATE POLICY "refunds_update_finance_only" ON public.refunds
  FOR UPDATE TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'FINANCE_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'FINANCE_MANAGER']));

-- order_ratings: require caller owns the DELIVERED order
DROP POLICY IF EXISTS "order_ratings_insert_own" ON public.order_ratings;
DROP POLICY IF EXISTS "order_ratings_buyer_insert" ON public.order_ratings;
CREATE POLICY "order_ratings_buyer_insert" ON public.order_ratings
  FOR INSERT TO authenticated
  WITH CHECK (
    buyer_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_ratings.order_id
        AND o.buyer_id = auth.uid()
        AND o.status = 'DELIVERED'
    )
  );

-- notifications: users can only read & mark their own read (no self-inserting forged alerts)
DROP POLICY IF EXISTS "Users manage own notifications" ON public.notifications;
DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
CREATE POLICY "notifications_select_own" ON public.notifications
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN']));
CREATE POLICY "notifications_update_own" ON public.notifications
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- user_roles: only SUPER_ADMIN can grant/modify/revoke global or SUPER_ADMIN roles
DROP POLICY IF EXISTS "Admins manage user roles" ON public.user_roles;
CREATE POLICY "Admins manage user roles" ON public.user_roles
  FOR ALL TO authenticated
  USING (
    public.has_exact_role(ARRAY['SUPER_ADMIN'])
    OR (
      public.has_exact_role(ARRAY['ADMIN'])
      AND town_id IS NOT NULL
      AND role_id NOT IN (SELECT id FROM public.roles WHERE code = 'SUPER_ADMIN')
    )
  )
  WITH CHECK (
    public.has_exact_role(ARRAY['SUPER_ADMIN'])
    OR (
      public.has_exact_role(ARRAY['ADMIN'])
      AND town_id IS NOT NULL
      AND role_id NOT IN (SELECT id FROM public.roles WHERE code = 'SUPER_ADMIN')
    )
  );

-- order_items: reassigned riders should NOT retain access (add drf.is_active = true)
DROP POLICY IF EXISTS "Order managers read order_items" ON public.order_items;
CREATE POLICY "Order managers read order_items" ON public.order_items
  FOR SELECT TO authenticated
  USING (
    public.can_manage_orders()
    OR EXISTS (
      SELECT 1 FROM public.order_fulfillments f
      JOIN public.delivery_run_fulfillments drf ON drf.fulfillment_id = f.id AND drf.is_active = true
      JOIN public.delivery_runs r ON r.id = drf.run_id
      JOIN public.delivery_partners dp ON dp.id = r.delivery_partner_id
      WHERE f.order_id = order_items.order_id
        AND dp.user_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 6. Guard & revoke unprotected SECURITY DEFINER RPCs
-- ----------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.reserve_stock_atomic(UUID, UUID, INT, UUID) FROM PUBLIC, authenticated, anon;
REVOKE EXECUTE ON FUNCTION public.release_stock_reservation_atomic(UUID) FROM PUBLIC, authenticated, anon;
REVOKE EXECUTE ON FUNCTION public.consume_reserved_stock_atomic(UUID) FROM PUBLIC, authenticated, anon;
REVOKE EXECUTE ON FUNCTION public.recalculate_order_totals(UUID) FROM PUBLIC, authenticated, anon;
REVOKE EXECUTE ON FUNCTION public.expire_stale_substitutions(UUID) FROM PUBLIC, authenticated, anon;
GRANT EXECUTE ON FUNCTION public.expire_stale_substitutions(UUID) TO service_role;
REVOKE EXECUTE ON FUNCTION public.enqueue_notification(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, authenticated, anon;
REVOKE EXECUTE ON FUNCTION public.raise_ops_alert(TEXT, TEXT, TEXT, TEXT, UUID, UUID, UUID, UUID, JSONB) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.reserve_stock_atomic(UUID, UUID, INT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_stock_reservation_atomic(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.consume_reserved_stock_atomic(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_notification(UUID, TEXT, TEXT, TEXT, TEXT) TO service_role;

-- Revoke legacy create_order_atomic (from 003/005) from authenticated if present
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT oid::regprocedure AS sig
    FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace
      AND proname = 'create_order_atomic'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, authenticated, anon', r.sig);
  END LOOP;
END $$;

-- Verify caller owns the run in record_delivery_location
CREATE OR REPLACE FUNCTION public.record_delivery_location(
  p_run_id UUID,
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_speed_mps DOUBLE PRECISION DEFAULT NULL,
  p_heading_deg DOUBLE PRECISION DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_partner_id UUID;
BEGIN
  SELECT id INTO v_partner_id FROM public.delivery_partners WHERE user_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery partner profile not found' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.delivery_runs
    WHERE id = p_run_id AND delivery_partner_id = v_partner_id
  ) THEN
    RAISE EXCEPTION 'Delivery run does not belong to you' USING ERRCODE = '42501';
  END IF;

  UPDATE public.delivery_partners
  SET current_location = ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
      last_seen_at = now(),
      updated_at = now()
  WHERE id = v_partner_id;

  INSERT INTO public.delivery_location_updates (run_id, delivery_partner_id, lat, lng, speed_mps, heading_deg)
  VALUES (p_run_id, v_partner_id, p_lat, p_lng, p_speed_mps, p_heading_deg);
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Lifecycle Correctness Fixes
-- ----------------------------------------------------------------------------
-- 7a. trg_orders_sync_on_cancel: restore non-variant listings.stock_qty too!
CREATE OR REPLACE FUNCTION public.trg_orders_sync_on_cancel()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res_id UUID;
  v_item RECORD;
BEGIN
  IF NEW.status = 'CANCELLED' AND OLD.status IS DISTINCT FROM 'CANCELLED' THEN
    FOR v_res_id IN
      SELECT id FROM public.inventory_reservations
      WHERE order_id = NEW.id AND status = 'ACTIVE'
      FOR UPDATE
    LOOP
      PERFORM public.release_stock_reservation_atomic(v_res_id);
    END LOOP;

    -- Restore direct listings.stock_qty for non-variant PRODUCT items.
    FOR v_item IN
      SELECT oi.listing_id, oi.qty
      FROM public.order_items oi
      WHERE oi.order_id = NEW.id
        AND oi.variant_id IS NULL
        AND oi.listing_type = 'PRODUCT'
        AND oi.is_removed = false
    LOOP
      UPDATE public.listings
         SET stock_qty = stock_qty + v_item.qty,
             is_available = true
       WHERE id = v_item.listing_id;
    END LOOP;

    UPDATE public.order_fulfillments
    SET fulfillment_status = 'CANCELLED', updated_at = now()
    WHERE order_id = NEW.id
      AND fulfillment_status NOT IN ('DELIVERED', 'CANCELLED', 'REJECTED', 'FAILED');

    DELETE FROM public.order_pick_tasks
    WHERE order_id = NEW.id AND status <> 'HANDED_OVER';
  END IF;
  RETURN NEW;
END;
$$;

-- 7b. trg_fulfillments_sync_order_status: avoid NOT NULL auth.uid() crash under service_role/pg_cron
CREATE OR REPLACE FUNCTION public.trg_fulfillments_sync_order_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
BEGIN
  IF NEW.fulfillment_status = 'OUT_FOR_DELIVERY'
     AND OLD.fulfillment_status IS DISTINCT FROM 'OUT_FOR_DELIVERY' THEN
    SELECT * INTO v_order FROM public.orders WHERE id = NEW.order_id FOR UPDATE;
    IF FOUND AND v_order.status IN ('PENDING', 'CONFIRMED', 'PREPARING') THEN
      UPDATE public.orders
      SET status = 'OUT_FOR_DELIVERY', updated_at = now()
      WHERE id = NEW.order_id;

      INSERT INTO public.order_status_history (order_id, from_status, to_status, changed_by, reason)
      VALUES (
        NEW.order_id,
        v_order.status,
        'OUT_FOR_DELIVERY',
        COALESCE(auth.uid(), v_order.buyer_id),
        'Synced when delivery leg went out for delivery'
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- 7c. rider_picked_up: verify run is active before updating fulfillments
CREATE OR REPLACE FUNCTION public.rider_picked_up(p_run_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_run public.delivery_runs%ROWTYPE;
  v_partner public.delivery_partners%ROWTYPE;
BEGIN
  SELECT * INTO v_run FROM public.delivery_runs WHERE id = p_run_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Run not found' USING ERRCODE = 'P0004';
  END IF;
  SELECT * INTO v_partner FROM public.delivery_partners WHERE id = v_run.delivery_partner_id;
  IF NOT FOUND OR v_partner.user_id <> auth.uid() THEN
    RAISE EXCEPTION 'Not your run' USING ERRCODE = '42501';
  END IF;
  IF v_run.status NOT IN ('ASSIGNED', 'ACCEPTED', 'PICKED_UP', 'IN_TRANSIT') THEN
    RAISE EXCEPTION 'Cannot mark pickup on a % run', v_run.status USING ERRCODE = 'P0013';
  END IF;

  UPDATE public.delivery_stops
  SET status = 'COMPLETED', completed_at = now()
  WHERE run_id = p_run_id AND stop_type = 'PICKUP' AND status <> 'COMPLETED';

  UPDATE public.delivery_runs
  SET status = 'IN_TRANSIT', started_at = COALESCE(started_at, now()), updated_at = now()
  WHERE id = p_run_id AND status IN ('ASSIGNED', 'ACCEPTED', 'PICKED_UP');

  UPDATE public.order_fulfillments f
  SET fulfillment_status = 'OUT_FOR_DELIVERY', updated_at = now()
  FROM public.delivery_run_fulfillments drf
  WHERE drf.run_id = p_run_id
    AND drf.fulfillment_id = f.id
    AND drf.is_active
    AND f.fulfillment_status IN ('PENDING', 'CONFIRMED', 'PICKING', 'PACKED', 'READY_FOR_PICKUP');

  RETURN true;
END;
$$;

-- 7d. switch_order_payment_to_cash: enforce cod_enabled, cod_max_paise & sync payments.method
CREATE OR REPLACE FUNCTION public.switch_order_payment_to_cash(p_order_id UUID)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_cod_enabled BOOLEAN := true;
  v_cod_max BIGINT := 200000;
BEGIN
  SELECT * INTO v_order FROM public.orders
  WHERE id = p_order_id AND buyer_id = auth.uid()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;
  IF v_order.status IN ('DELIVERED', 'CANCELLED') THEN
    RAISE EXCEPTION 'This order is already closed' USING ERRCODE = 'P0013';
  END IF;
  IF v_order.payment_status = 'PAID' THEN
    RAISE EXCEPTION 'This order is already paid' USING ERRCODE = 'P0013';
  END IF;

  IF v_order.payment_method <> 'COD' THEN
    SELECT COALESCE((SELECT (value #>> '{}')::boolean FROM public.platform_settings WHERE key = 'cod_enabled'), true) INTO v_cod_enabled;
    SELECT COALESCE((SELECT (value)::bigint FROM public.platform_settings WHERE key = 'cod_max_paise'), 200000) INTO v_cod_max;
    IF NOT v_cod_enabled THEN
      RAISE EXCEPTION 'Cash on Delivery is currently disabled' USING ERRCODE = 'P0006';
    END IF;
    IF v_order.total_paise > v_cod_max THEN
      RAISE EXCEPTION 'Cash on Delivery is capped at Rs %', round(v_cod_max / 100.0, 0) USING ERRCODE = 'P0006';
    END IF;

    INSERT INTO public.payment_transactions (order_id, method, amount_paise, status, collected_by, reference_note)
    VALUES (p_order_id, 'UPI_DOOR', v_order.total_paise, 'FAILED', auth.uid(), 'Customer switched to cash at the door');

    UPDATE public.orders
    SET payment_method = 'COD', payment_status = 'UNPAID', updated_at = now()
    WHERE id = p_order_id
    RETURNING * INTO v_order;

    UPDATE public.payments SET method = 'COD', updated_at = now() WHERE order_id = p_order_id;
  END IF;

  RETURN v_order;
END;
$$;

-- 7e. admin_resolve_ticket: require finance/admin role when issuing a refund!
CREATE OR REPLACE FUNCTION public.admin_resolve_ticket(p_ticket_id UUID, p_note TEXT, p_refund_paise BIGINT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_ticket public.support_tickets%ROWTYPE;
  v_total BIGINT;
  v_refunded BIGINT;
BEGIN
  IF NOT public.can_manage_orders() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_note IS NULL OR trim(p_note) = '' THEN
    RAISE EXCEPTION 'Write a short note for the customer' USING ERRCODE = 'P0060';
  END IF;
  SELECT * INTO v_ticket FROM public.support_tickets WHERE id = p_ticket_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Problem not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_ticket.status IN ('RESOLVED', 'CLOSED') THEN
    RAISE EXCEPTION 'This problem is already closed' USING ERRCODE = 'P0061';
  END IF;

  IF p_refund_paise IS NOT NULL AND p_refund_paise > 0 THEN
    IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'FINANCE_MANAGER']) THEN
      RAISE EXCEPTION 'Only finance or admin can approve refunds' USING ERRCODE = '42501';
    END IF;
    IF v_ticket.order_id IS NULL THEN
      RAISE EXCEPTION 'This problem has no order to refund' USING ERRCODE = 'P0062';
    END IF;
    SELECT total_paise INTO v_total FROM public.orders WHERE id = v_ticket.order_id;
    SELECT COALESCE(SUM(amount_paise), 0) INTO v_refunded FROM public.refunds
     WHERE order_id = v_ticket.order_id AND status IN ('REQUESTED', 'APPROVED', 'PROCESSED');
    IF p_refund_paise + v_refunded > v_total THEN
      RAISE EXCEPTION 'REFUND_TOO_HIGH: refunds cannot be more than the order total' USING ERRCODE = 'P0063';
    END IF;
    INSERT INTO public.refunds (order_id, requested_by, approved_by, amount_paise, reason, status)
    VALUES (v_ticket.order_id, v_ticket.user_id, auth.uid(), p_refund_paise, trim(p_note), 'APPROVED');
  END IF;

  INSERT INTO public.support_messages (ticket_id, sender_id, is_staff, body)
  VALUES (p_ticket_id, auth.uid(), true, trim(p_note));
  UPDATE public.support_tickets SET status = 'RESOLVED', updated_at = now() WHERE id = p_ticket_id;

  BEGIN
    PERFORM public.enqueue_notification(v_ticket.user_id, 'Your problem is sorted',
      trim(p_note), 'SUPPORT', v_ticket.ticket_number);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  PERFORM public.log_audit_event('RESOLVE_TICKET', 'support_ticket', p_ticket_id::text, NULL,
    jsonb_build_object('refund_paise', p_refund_paise));
END;
$$;

-- 7f. trg_inventory_alert: deduplicate per town_id + variant_id
CREATE OR REPLACE FUNCTION public.trg_inventory_alert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_variant public.product_variants%ROWTYPE;
  v_warehouse public.warehouses%ROWTYPE;
BEGIN
  IF NEW.available_qty <= NEW.min_stock_threshold THEN
    SELECT * INTO v_warehouse FROM public.warehouses WHERE id = NEW.warehouse_id;
    IF EXISTS (
      SELECT 1 FROM public.ops_alerts
      WHERE alert_type = 'LOW_STOCK'
        AND status = 'OPEN'
        AND town_id IS NOT DISTINCT FROM v_warehouse.town_id
        AND metadata->>'variant_id' = NEW.variant_id::text
    ) THEN
      RETURN NEW;
    END IF;

    SELECT * INTO v_variant FROM public.product_variants WHERE id = NEW.variant_id;
    PERFORM public.raise_ops_alert(
      'LOW_STOCK',
      CASE WHEN NEW.available_qty = 0 THEN 'HIGH' ELSE 'MEDIUM' END,
      'Low stock: ' || COALESCE(v_variant.variant_name, 'item'),
      'Available quantity is ' || NEW.available_qty || ' (threshold ' || NEW.min_stock_threshold || ') at ' ||
        COALESCE(v_warehouse.name, 'warehouse') || '.',
      NULL, NULL, NULL, v_warehouse.town_id,
      jsonb_build_object('variant_id', NEW.variant_id, 'warehouse_id', NEW.warehouse_id, 'available_qty', NEW.available_qty)
    );
  END IF;
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. Performance: Missing leading-column FK indexes on hot tables
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_coupon ON public.coupon_redemptions (coupon_id);
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_order ON public.coupon_redemptions (order_id);
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_user ON public.coupon_redemptions (user_id);
CREATE INDEX IF NOT EXISTS idx_delivery_loc_partner ON public.delivery_location_updates (delivery_partner_id);
CREATE INDEX IF NOT EXISTS idx_delivery_run_fulfillments_run ON public.delivery_run_fulfillments (run_id);
CREATE INDEX IF NOT EXISTS idx_delivery_runs_partner ON public.delivery_runs (delivery_partner_id);
CREATE INDEX IF NOT EXISTS idx_delivery_runs_town ON public.delivery_runs (town_id);
CREATE INDEX IF NOT EXISTS idx_delivery_stops_fulfillment ON public.delivery_stops (fulfillment_id);
CREATE INDEX IF NOT EXISTS idx_inventory_variant ON public.inventory (variant_id);
CREATE INDEX IF NOT EXISTS idx_inventory_batches_variant ON public.inventory_batches (variant_id);
CREATE INDEX IF NOT EXISTS idx_inventory_reservations_order ON public.inventory_reservations (order_id);
CREATE INDEX IF NOT EXISTS idx_inventory_reservations_variant ON public.inventory_reservations (variant_id);
CREATE INDEX IF NOT EXISTS idx_inventory_reservations_wh ON public.inventory_reservations (warehouse_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications (user_id);
CREATE INDEX IF NOT EXISTS idx_notif_logs_notif ON public.notification_delivery_logs (notification_id);
CREATE INDEX IF NOT EXISTS idx_notif_logs_user ON public.notification_delivery_logs (user_id);
CREATE INDEX IF NOT EXISTS idx_order_fulfillments_wh ON public.order_fulfillments (warehouse_id);
CREATE INDEX IF NOT EXISTS idx_order_items_listing ON public.order_items (listing_id);
CREATE INDEX IF NOT EXISTS idx_order_pick_items_task ON public.order_pick_items (pick_task_id);
CREATE INDEX IF NOT EXISTS idx_order_pick_items_variant ON public.order_pick_items (variant_id);
CREATE INDEX IF NOT EXISTS idx_order_pick_tasks_assignee ON public.order_pick_tasks (assigned_to);
CREATE INDEX IF NOT EXISTS idx_order_pick_tasks_wh ON public.order_pick_tasks (warehouse_id);
CREATE INDEX IF NOT EXISTS idx_payments_order ON public.payments (order_id);
CREATE INDEX IF NOT EXISTS idx_payments_user ON public.payments (user_id);
CREATE INDEX IF NOT EXISTS idx_payment_tx_collected_by ON public.payment_transactions (collected_by);
CREATE INDEX IF NOT EXISTS idx_payment_tx_fulfillment ON public.payment_transactions (fulfillment_id);
CREATE INDEX IF NOT EXISTS idx_payment_tx_order ON public.payment_transactions (order_id);
CREATE INDEX IF NOT EXISTS idx_product_images_product ON public.product_images (product_id);
CREATE INDEX IF NOT EXISTS idx_product_images_variant ON public.product_images (variant_id);
CREATE INDEX IF NOT EXISTS idx_refunds_approved_by ON public.refunds (approved_by);
CREATE INDEX IF NOT EXISTS idx_refunds_order ON public.refunds (order_id);
CREATE INDEX IF NOT EXISTS idx_refunds_payment ON public.refunds (payment_id);
CREATE INDEX IF NOT EXISTS idx_refunds_requested_by ON public.refunds (requested_by);
CREATE INDEX IF NOT EXISTS idx_stock_movements_updated_by ON public.stock_movements (updated_by);
CREATE INDEX IF NOT EXISTS idx_stock_movements_wh ON public.stock_movements (warehouse_id);
CREATE INDEX IF NOT EXISTS idx_support_messages_sender ON public.support_messages (sender_id);
CREATE INDEX IF NOT EXISTS idx_support_messages_ticket ON public.support_messages (ticket_id);
CREATE INDEX IF NOT EXISTS idx_support_tickets_assignee ON public.support_tickets (assigned_to);
CREATE INDEX IF NOT EXISTS idx_support_tickets_order ON public.support_tickets (order_id);
CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON public.support_tickets (user_id);
CREATE INDEX IF NOT EXISTS idx_ops_alerts_open_low_stock ON public.ops_alerts (town_id, (metadata->>'variant_id'))
  WHERE alert_type = 'LOW_STOCK' AND status = 'OPEN';

NOTIFY pgrst, 'reload schema';
