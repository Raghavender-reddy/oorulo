-- ============================================================================
-- OoruLo Migration 009: Phase 1 PRD Launch-Critical Implementation
-- Covers: R-CFG-01, R-CAT-01, R-ORD-01, R-ORD-02, R-REST-01, R-DEL-02,
--         R-PAY-01, R-FIN-01, R-REF-01, R-SEC-01
-- Additive & backward-compatible migration.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. CENTRALIZED PLATFORM CONFIGURATION (R-CFG-01)
-- ----------------------------------------------------------------------------
INSERT INTO public.platform_settings (key, value, description) VALUES
  ('service_start_ist', '"07:00"'::jsonb, 'Daily service opening time in Asia/Kolkata (HH24:MI)'),
  ('service_end_ist', '"19:00"'::jsonb, 'Daily service closing time in Asia/Kolkata (HH24:MI)'),
  ('service_radius_meters', '5000'::jsonb, 'Central PostGIS serviceability radius in meters (5 km)'),
  ('delivery_fee_paise', '2000'::jsonb, 'Flat delivery fee in paise charged once per order (Rs 20)'),
  ('min_order_paise', '20000'::jsonb, 'Minimum order subtotal in paise (Rs 200)'),
  ('cod_max_paise', '200000'::jsonb, 'Maximum order total eligible for Cash on Delivery (Rs 2000)'),
  ('restaurant_sla_seconds', '300'::jsonb, 'Restaurant partner acceptance SLA in seconds (5 minutes)'),
  ('pilot_town_id', '"a1000000-0000-4000-8000-000000000004"'::jsonb, 'Active pilot town UUID (Makthal)')
ON CONFLICT (key) DO UPDATE
SET value = EXCLUDED.value,
    description = EXCLUDED.description,
    updated_at = now();

UPDATE public.platform_settings
SET value = '5000'::jsonb, updated_at = now()
WHERE key = 'default_serviceability_radius_meters';

DROP POLICY IF EXISTS "Public read safe platform_settings" ON public.platform_settings;
CREATE POLICY "Public read safe platform_settings" ON public.platform_settings
  FOR SELECT TO anon, authenticated
  USING (key IN (
    'default_serviceability_radius_meters',
    'service_radius_meters',
    'service_start_ist',
    'service_end_ist',
    'delivery_fee_paise',
    'min_order_paise',
    'cod_max_paise',
    'restaurant_sla_seconds',
    'pilot_town_id',
    'cod_enabled',
    'upi_enabled'
  ));

-- ----------------------------------------------------------------------------
-- 2. 2-LEG ORDER FULFILLMENTS & ITEM METADATA (R-ORD-01, R-ORD-02, R-REST-01)
-- ----------------------------------------------------------------------------
ALTER TABLE public.order_fulfillments
  ADD COLUMN IF NOT EXISTS leg_type TEXT NOT NULL DEFAULT 'GROCERY_WAREHOUSE',
  ADD COLUMN IF NOT EXISTS shop_id UUID REFERENCES public.shops(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sla_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS collected_method TEXT,
  ADD COLUMN IF NOT EXISTS collected_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS collected_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS collected_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.order_fulfillments
  DROP CONSTRAINT IF EXISTS order_fulfillments_leg_type_check;
ALTER TABLE public.order_fulfillments
  ADD CONSTRAINT order_fulfillments_leg_type_check
  CHECK (leg_type IN ('GROCERY_WAREHOUSE', 'RESTAURANT_FOOD'));

ALTER TABLE public.order_fulfillments
  DROP CONSTRAINT IF EXISTS order_fulfillments_fulfillment_status_check;
ALTER TABLE public.order_fulfillments
  ADD CONSTRAINT order_fulfillments_fulfillment_status_check
  CHECK (fulfillment_status IN (
    'PENDING', 'CONFIRMED', 'PICKING', 'PREPARING', 'PACKED',
    'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED', 'REJECTED', 'CANCELLED'
  ));

ALTER TABLE public.order_fulfillments
  DROP CONSTRAINT IF EXISTS order_fulfillments_collected_method_check;
ALTER TABLE public.order_fulfillments
  ADD CONSTRAINT order_fulfillments_collected_method_check
  CHECK (collected_method IS NULL OR collected_method IN ('COD_CASH', 'UPI_DOOR', 'PREPAID'));

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS shop_id UUID REFERENCES public.shops(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS service_slug TEXT DEFAULT 'grocery',
  ADD COLUMN IF NOT EXISTS variant_id UUID REFERENCES public.product_variants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS fulfillment_id UUID REFERENCES public.order_fulfillments(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_order_fulfillments_shop_status
  ON public.order_fulfillments (shop_id, fulfillment_status);
CREATE INDEX IF NOT EXISTS idx_order_fulfillments_order_leg
  ON public.order_fulfillments (order_id, leg_type);

-- Restaurant partners can view & update their own restaurant fulfillment legs
DROP POLICY IF EXISTS "Restaurant owners read their fulfillments" ON public.order_fulfillments;
CREATE POLICY "Restaurant owners read their fulfillments" ON public.order_fulfillments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = order_fulfillments.shop_id
        AND s.owner_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 3. RIDER DAILY SHIFT CASH SETTLEMENT & PAYMENT TRANSACTIONS (R-FIN-01)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  fulfillment_id UUID REFERENCES public.order_fulfillments(id) ON DELETE SET NULL,
  method TEXT NOT NULL CHECK (method IN ('COD_CASH', 'UPI_DOOR', 'UPI_INTENT', 'GATEWAY')),
  amount_paise BIGINT NOT NULL CHECK (amount_paise >= 0),
  status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED', 'REFUNDED')),
  collected_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reference_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rider_cash_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_partner_id UUID NOT NULL REFERENCES public.delivery_partners(id) ON DELETE CASCADE,
  settlement_date DATE NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date,
  expected_cash_paise BIGINT NOT NULL DEFAULT 0 CHECK (expected_cash_paise >= 0),
  handed_over_paise BIGINT NOT NULL DEFAULT 0 CHECK (handed_over_paise >= 0),
  shortfall_paise BIGINT GENERATED ALWAYS AS (expected_cash_paise - handed_over_paise) STORED,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SETTLED', 'SHORTFALL_OPEN')),
  reconciled_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reconciled_at TIMESTAMPTZ,
  UNIQUE (delivery_partner_id, settlement_date)
);

ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rider_cash_settlements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Payment transactions staff and owner read" ON public.payment_transactions;
CREATE POLICY "Payment transactions staff and owner read" ON public.payment_transactions
  FOR SELECT TO authenticated
  USING (
    collected_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = payment_transactions.order_id AND o.buyer_id = auth.uid())
    OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'FINANCE_MANAGER', 'OPERATIONS_MANAGER'])
  );

DROP POLICY IF EXISTS "Rider settlements finance and partner read" ON public.rider_cash_settlements;
CREATE POLICY "Rider settlements finance and partner read" ON public.rider_cash_settlements
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.delivery_partners dp
      WHERE dp.id = rider_cash_settlements.delivery_partner_id
        AND dp.user_id = auth.uid()
    )
    OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'FINANCE_MANAGER', 'DELIVERY_SUPERVISOR'])
  );

-- ----------------------------------------------------------------------------
-- 4. CENTRALIZED MULTI-LEG ORDER CREATION RPC (R-ORD-01, R-CFG-01, R-CAT-01)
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
  v_variant RECORD;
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

  -- Enforce operating hours (7am-7pm IST) unless SUPER_ADMIN testing override
  v_now_ist := (now() AT TIME ZONE 'Asia/Kolkata')::time;
  IF (v_now_ist < v_start_ist OR v_now_ist > v_end_ist)
     AND NOT public.has_role('SUPER_ADMIN') THEN
    RAISE EXCEPTION 'OoruLo operates daily between % and % IST', to_char(v_start_ist, 'HH24:MI'), to_char(v_end_ist, 'HH24:MI')
      USING ERRCODE = 'P0007';
  END IF;

  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Cart cannot be empty' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_town FROM public.towns WHERE id = p_town_id AND is_launched = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected town is not currently active' USING ERRCODE = 'P0004';
  END IF;

  SELECT * INTO v_warehouse
  FROM public.warehouses
  WHERE is_operational = true AND (town_id = p_town_id OR is_central = true)
  ORDER BY (town_id = p_town_id) DESC, is_central DESC, created_at ASC
  LIMIT 1;

  v_delivery_geog := ST_SetSRID(ST_MakePoint(p_delivery_lng, p_delivery_lat), 4326)::geography;

  -- Enforce 5 km serviceability radius from warehouse (or town center fallback)
  IF v_warehouse.location IS NOT NULL THEN
    IF NOT ST_DWithin(v_warehouse.location, v_delivery_geog, v_radius_meters) THEN
      RAISE EXCEPTION 'Delivery address is outside our % km service area', round(v_radius_meters / 1000.0, 1)
        USING ERRCODE = 'P0005';
    END IF;
  ELSIF v_town.center_location IS NOT NULL THEN
    IF NOT ST_DWithin(v_town.center_location, v_delivery_geog, v_radius_meters) THEN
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

  -- Remove default placeholder fulfillment created by trigger if we're inserting exact legs
  DELETE FROM public.order_fulfillments WHERE order_id = v_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := (v_item->>'qty')::int;
    SELECT * INTO v_listing FROM public.listings WHERE id = (v_item->>'listing_id')::uuid;
    v_service_slug := COALESCE(NULLIF(v_item->>'service_slug', ''), CASE WHEN v_listing.category ILIKE '%food%' OR v_listing.category ILIKE '%restaurant%' THEN 'food' ELSE 'grocery' END);
    v_shop_id := COALESCE(NULLIF(v_item->>'shop_id', '')::uuid, v_listing.shop_id);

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

      -- Reserve warehouse inventory if linked to a product variant; otherwise atomically check/decrement listing
      SELECT pv.id INTO v_variant
      FROM public.product_variants pv
      JOIN public.products p ON p.id = pv.product_id
      WHERE p.legacy_listing_id = v_listing.id
      ORDER BY pv.created_at ASC
      LIMIT 1;

      IF v_variant.id IS NOT NULL AND v_warehouse.id IS NOT NULL THEN
        PERFORM public.reserve_stock_atomic(v_warehouse.id, v_variant.id, v_qty, v_order_id);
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
      v_listing.price_paise * v_qty, v_shop_id, v_service_slug, v_variant.id, v_fulfillment_id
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

GRANT EXECUTE ON FUNCTION public.create_order_atomic_v2(UUID, UUID, public.payment_method, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, JSONB, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. PER-LEG TRANSITION & RIDER DOOR COLLECTION RPCs (R-ORD-02, R-DEL-02)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transition_fulfillment_leg(
  p_fulfillment_id UUID,
  p_to_status TEXT,
  p_reason TEXT DEFAULT NULL
)
RETURNS public.order_fulfillments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_leg public.order_fulfillments%ROWTYPE;
  v_is_owner BOOLEAN := false;
  v_is_staff BOOLEAN := false;
  v_is_rider BOOLEAN := false;
  v_valid BOOLEAN := false;
  v_all_delivered BOOLEAN;
  v_any_active BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_leg FROM public.order_fulfillments WHERE id = p_fulfillment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fulfillment leg not found' USING ERRCODE = 'P0004';
  END IF;

  IF v_leg.shop_id IS NOT NULL THEN
    SELECT EXISTS(SELECT 1 FROM public.shops WHERE id = v_leg.shop_id AND owner_id = auth.uid()) INTO v_is_owner;
  END IF;

  v_is_staff := public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'WAREHOUSE_MANAGER', 'PICKER_PACKER', 'DELIVERY_SUPERVISOR']);
  SELECT EXISTS(
    SELECT 1 FROM public.delivery_run_fulfillments drf
    JOIN public.delivery_runs dr ON dr.id = drf.run_id
    JOIN public.delivery_partners dp ON dp.id = dr.delivery_partner_id
    WHERE drf.fulfillment_id = p_fulfillment_id AND drf.is_active = true AND dp.user_id = auth.uid()
  ) INTO v_is_rider;

  IF NOT (v_is_owner OR v_is_staff OR v_is_rider) THEN
    RAISE EXCEPTION 'Unauthorized fulfillment leg transition' USING ERRCODE = '42501';
  END IF;

  -- Enforce strict leg state machine (restaurants cannot jump to OUT_FOR_DELIVERY or DELIVERED)
  IF v_leg.leg_type = 'RESTAURANT_FOOD' AND v_is_owner AND NOT v_is_staff AND NOT v_is_rider THEN
    v_valid := CASE v_leg.fulfillment_status
      WHEN 'PENDING' THEN p_to_status IN ('CONFIRMED', 'REJECTED')
      WHEN 'CONFIRMED' THEN p_to_status IN ('PREPARING', 'CANCELLED')
      WHEN 'PREPARING' THEN p_to_status IN ('READY_FOR_PICKUP')
      ELSE false
    END;
  ELSE
    v_valid := CASE v_leg.fulfillment_status
      WHEN 'PENDING' THEN p_to_status IN ('CONFIRMED', 'REJECTED', 'CANCELLED')
      WHEN 'CONFIRMED' THEN p_to_status IN ('PICKING', 'PREPARING', 'CANCELLED')
      WHEN 'PICKING' THEN p_to_status IN ('PACKED', 'CANCELLED')
      WHEN 'PREPARING' THEN p_to_status IN ('READY_FOR_PICKUP', 'CANCELLED')
      WHEN 'PACKED' THEN p_to_status IN ('READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'CANCELLED')
      WHEN 'READY_FOR_PICKUP' THEN p_to_status IN ('OUT_FOR_DELIVERY', 'CANCELLED')
      WHEN 'OUT_FOR_DELIVERY' THEN p_to_status IN ('DELIVERED', 'FAILED')
      ELSE false
    END;
  END IF;

  IF NOT v_valid THEN
    RAISE EXCEPTION 'Invalid fulfillment leg transition from % to %', v_leg.fulfillment_status, p_to_status
      USING ERRCODE = 'P0004';
  END IF;

  UPDATE public.order_fulfillments
  SET fulfillment_status = p_to_status,
      rejection_reason = CASE WHEN p_to_status IN ('REJECTED', 'FAILED', 'CANCELLED') THEN NULLIF(trim(COALESCE(p_reason, '')), '') ELSE rejection_reason END,
      updated_at = now()
  WHERE id = p_fulfillment_id
  RETURNING * INTO v_leg;

  -- Derive parent order status safely within valid public.order_status enum
  SELECT NOT EXISTS (
    SELECT 1 FROM public.order_fulfillments
    WHERE order_id = v_leg.order_id AND fulfillment_status NOT IN ('DELIVERED', 'CANCELLED', 'REJECTED')
  ) INTO v_all_delivered;

  SELECT EXISTS (
    SELECT 1 FROM public.order_fulfillments
    WHERE order_id = v_leg.order_id AND fulfillment_status = 'OUT_FOR_DELIVERY'
  ) INTO v_any_active;

  IF v_all_delivered AND EXISTS (SELECT 1 FROM public.order_fulfillments WHERE order_id = v_leg.order_id AND fulfillment_status = 'DELIVERED') THEN
    UPDATE public.orders SET status = 'DELIVERED', updated_at = now() WHERE id = v_leg.order_id;
  ELSIF v_any_active THEN
    UPDATE public.orders SET status = 'OUT_FOR_DELIVERY', updated_at = now() WHERE id = v_leg.order_id;
  ELSIF p_to_status IN ('PICKING', 'PREPARING', 'PACKED', 'READY_FOR_PICKUP') THEN
    UPDATE public.orders SET status = 'PREPARING', updated_at = now() WHERE id = v_leg.order_id AND status IN ('PENDING', 'CONFIRMED');
  ELSIF p_to_status = 'CONFIRMED' THEN
    UPDATE public.orders SET status = 'CONFIRMED', updated_at = now() WHERE id = v_leg.order_id AND status = 'PENDING';
  END IF;

  RETURN v_leg;
END;
$$;

CREATE OR REPLACE FUNCTION public.confirm_delivery_collection(
  p_fulfillment_id UUID,
  p_collected_method TEXT,
  p_collected_paise BIGINT,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.order_fulfillments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_leg public.order_fulfillments%ROWTYPE;
  v_partner_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_collected_method NOT IN ('COD_CASH', 'UPI_DOOR', 'PREPAID') THEN
    RAISE EXCEPTION 'Invalid collection method';
  END IF;

  v_leg := public.transition_fulfillment_leg(p_fulfillment_id, 'DELIVERED', p_notes);

  UPDATE public.order_fulfillments
  SET collected_method = p_collected_method,
      collected_paise = GREATEST(0, COALESCE(p_collected_paise, 0)),
      collected_at = now(),
      collected_by = auth.uid()
  WHERE id = p_fulfillment_id
  RETURNING * INTO v_leg;

  INSERT INTO public.payment_transactions (
    order_id, fulfillment_id, method, amount_paise, status, collected_by, reference_note
  ) VALUES (
    v_leg.order_id, p_fulfillment_id, p_collected_method, GREATEST(0, COALESCE(p_collected_paise, 0)),
    'COMPLETED', auth.uid(), p_notes
  );

  -- Mark order PAID once delivered & door payment confirmed
  UPDATE public.orders
  SET payment_status = 'PAID', updated_at = now()
  WHERE id = v_leg.order_id AND payment_status IN ('UNPAID', 'PENDING_VERIFICATION');

  -- Accumulate rider expected COD cash for today's shift settlement
  IF p_collected_method = 'COD_CASH' AND COALESCE(p_collected_paise, 0) > 0 THEN
    SELECT id INTO v_partner_id FROM public.delivery_partners WHERE user_id = auth.uid() LIMIT 1;
    IF v_partner_id IS NOT NULL THEN
      INSERT INTO public.rider_cash_settlements (delivery_partner_id, expected_cash_paise)
      VALUES (v_partner_id, p_collected_paise)
      ON CONFLICT (delivery_partner_id, settlement_date) DO UPDATE
      SET expected_cash_paise = public.rider_cash_settlements.expected_cash_paise + EXCLUDED.expected_cash_paise;
    END IF;
  END IF;

  RETURN v_leg;
END;
$$;

CREATE OR REPLACE FUNCTION public.reconcile_rider_settlement(
  p_settlement_id UUID,
  p_handed_over_paise BIGINT,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.rider_cash_settlements
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.rider_cash_settlements%ROWTYPE;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'FINANCE_MANAGER']) THEN
    RAISE EXCEPTION 'Unauthorized rider cash reconciliation' USING ERRCODE = '42501';
  END IF;

  UPDATE public.rider_cash_settlements
  SET handed_over_paise = GREATEST(0, p_handed_over_paise),
      status = CASE WHEN expected_cash_paise <= GREATEST(0, p_handed_over_paise) THEN 'SETTLED' ELSE 'SHORTFALL_OPEN' END,
      reconciled_by = auth.uid(),
      reconciled_at = now(),
      notes = COALESCE(p_notes, notes)
  WHERE id = p_settlement_id
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Settlement record not found';
  END IF;

  PERFORM public.log_audit_event('RIDER_CASH_RECONCILED', 'rider_cash_settlement', p_settlement_id::text, NULL,
    jsonb_build_object('expected_paise', v_row.expected_cash_paise, 'handed_over_paise', v_row.handed_over_paise, 'shortfall_paise', v_row.shortfall_paise));

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.transition_fulfillment_leg(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_delivery_collection(UUID, TEXT, BIGINT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_rider_settlement(UUID, BIGINT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. REFUND SEPARATION OF DUTIES & COD PRE-DELIVERY BLOCK (R-REF-01)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_refund_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = NEW.order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found for refund request';
  END IF;

  IF v_order.payment_method = 'COD' AND v_order.status <> 'DELIVERED' AND v_order.payment_status <> 'PAID' THEN
    RAISE EXCEPTION 'Cannot request refund for an unpaid/undelivered COD order' USING ERRCODE = 'P0008';
  END IF;

  IF NEW.amount_paise > v_order.total_paise THEN
    RAISE EXCEPTION 'Refund amount cannot exceed order total';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_refunds_validate_request ON public.refunds;
CREATE TRIGGER trg_refunds_validate_request
  BEFORE INSERT ON public.refunds
  FOR EACH ROW EXECUTE FUNCTION public.validate_refund_request();

CREATE OR REPLACE FUNCTION public.approve_refund_atomic(
  p_refund_id UUID,
  p_decision TEXT
)
RETURNS public.refunds
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_refund public.refunds%ROWTYPE;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'FINANCE_MANAGER']) THEN
    RAISE EXCEPTION 'Only Finance Manager or Super Admin may approve refunds' USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('APPROVED', 'REJECTED', 'PROCESSED') THEN
    RAISE EXCEPTION 'Invalid refund decision';
  END IF;

  SELECT * INTO v_refund FROM public.refunds WHERE id = p_refund_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Refund not found';
  END IF;

  -- Separation of duties: requester cannot approve their own refund
  IF v_refund.requested_by = auth.uid() AND p_decision IN ('APPROVED', 'PROCESSED') THEN
    RAISE EXCEPTION 'Separation of duties violation: requester cannot approve their own refund' USING ERRCODE = '42501';
  END IF;

  UPDATE public.refunds
  SET status = p_decision, approved_by = auth.uid(), updated_at = now()
  WHERE id = p_refund_id
  RETURNING * INTO v_refund;

  PERFORM public.log_audit_event('REFUND_' || p_decision, 'refund', p_refund_id::text, NULL, jsonb_build_object('amount_paise', v_refund.amount_paise));

  RETURN v_refund;
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. SECURITY & RLS HARDENING (R-SEC-01)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Staff read inventory" ON public.inventory;
CREATE POLICY "Staff read inventory" ON public.inventory
  FOR SELECT TO authenticated
  USING (public.has_exact_role(ARRAY[
    'SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CATALOG_MANAGER', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER', 'PICKER_PACKER'
  ]));

DROP POLICY IF EXISTS "Delivery location updates access" ON public.delivery_location_updates;
CREATE POLICY "Delivery location updates access" ON public.delivery_location_updates
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.delivery_partners dp
      WHERE dp.id = delivery_location_updates.delivery_partner_id AND dp.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1
      FROM public.delivery_run_fulfillments drf
      JOIN public.order_fulfillments f ON f.id = drf.fulfillment_id
      JOIN public.orders o ON o.id = f.order_id
      WHERE drf.run_id = delivery_location_updates.run_id
        AND drf.is_active = true
        AND o.buyer_id = auth.uid()
    )
    OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'DELIVERY_SUPERVISOR'])
  );

-- Safe public storefront catalog RPC (exposes availability without raw inventory RLS exposure)
CREATE OR REPLACE FUNCTION public.get_storefront_grocery_catalog(p_town_id UUID DEFAULT NULL)
RETURNS TABLE (
  product_id UUID,
  variant_id UUID,
  listing_id UUID,
  title TEXT,
  category TEXT,
  unit_label TEXT,
  mrp_paise BIGINT,
  selling_price_paise BIGINT,
  image_url TEXT,
  in_stock BOOLEAN,
  available_qty INT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id AS product_id,
    pv.id AS variant_id,
    p.legacy_listing_id AS listing_id,
    p.name AS title,
    COALESCE(c.name, 'Grocery Essentials') AS category,
    COALESCE(pv.package_size || ' ' || pv.unit, '1 unit') AS unit_label,
    pv.mrp_paise,
    pv.selling_price_paise,
    (SELECT pi.image_url FROM public.product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1) AS image_url,
    COALESCE(SUM(i.available_qty), 0) > 0 AS in_stock,
    LEAST(COALESCE(SUM(i.available_qty), 0), 50)::int AS available_qty
  FROM public.products p
  JOIN public.product_variants pv ON pv.product_id = p.id AND pv.is_active = true
  LEFT JOIN public.categories c ON c.id = p.category_id
  LEFT JOIN public.inventory i ON i.variant_id = pv.id
  LEFT JOIN public.warehouses w ON w.id = i.warehouse_id AND w.is_operational = true
  WHERE p.is_active = true
    AND p.is_visible = true
    AND (p_town_id IS NULL OR w.town_id IS NULL OR w.town_id = p_town_id OR w.is_central = true)
  GROUP BY p.id, pv.id, p.legacy_listing_id, p.name, c.name, pv.package_size, pv.unit, pv.mrp_paise, pv.selling_price_paise
  ORDER BY p.name ASC;
$$;

GRANT EXECUTE ON FUNCTION public.get_storefront_grocery_catalog(UUID) TO anon, authenticated;
