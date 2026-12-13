-- ============================================================================
-- 014_map_hub_phase_a.sql
-- Phase A of the hub model:
--   * hub = the town-local Oorulo shop (no separate hubs/partners table)
--   * SEC-02 town-scoped staff reads
--   * SEC-05 server-side eligibility in create_order_v3
--   * check_eligibility + report_rider_location + retention
-- Additive and idempotent where possible.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. HUB SHOP
-- ----------------------------------------------------------------------------
ALTER TABLE public.shops
  ADD COLUMN IF NOT EXISTS is_hub BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS opens_at TIME NOT NULL DEFAULT '07:00',
  ADD COLUMN IF NOT EXISTS closes_at TIME NOT NULL DEFAULT '19:00',
  ADD COLUMN IF NOT EXISTS service_zone GEOGRAPHY(Polygon, 4326);

-- Exactly one hub shop per town.
CREATE UNIQUE INDEX IF NOT EXISTS one_hub_shop_per_town
  ON public.shops (town_id) WHERE is_hub;

-- Link the stock location to the storefront.
ALTER TABLE public.warehouses
  ADD COLUMN IF NOT EXISTS hub_shop_id UUID REFERENCES public.shops(id) ON DELETE SET NULL;

-- One hub warehouse per town (the central DC keeps hub_shop_id NULL).
CREATE UNIQUE INDEX IF NOT EXISTS one_hub_warehouse_per_town
  ON public.warehouses (town_id) WHERE hub_shop_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 2. ORDER ELIGIBILITY SNAPSHOT
-- ----------------------------------------------------------------------------
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS device_lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS device_lng DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS device_accuracy_m DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS eligibility_result TEXT,
  ADD COLUMN IF NOT EXISTS eligibility_checked_at TIMESTAMPTZ;

-- ----------------------------------------------------------------------------
-- 3. DROP POINT ON SAVED ADDRESSES
-- ----------------------------------------------------------------------------
ALTER TABLE public.buyer_addresses
  ADD COLUMN IF NOT EXISTS drop_location GEOGRAPHY(Point, 4326),
  ADD COLUMN IF NOT EXISTS last_check_result TEXT,
  ADD COLUMN IF NOT EXISTS eligibility_checked_at TIMESTAMPTZ;

-- ----------------------------------------------------------------------------
-- 4. RIDER LOCATION PIPELINE
-- ----------------------------------------------------------------------------
ALTER TABLE public.delivery_runs
  ADD COLUMN IF NOT EXISTS hub_shop_id UUID REFERENCES public.shops(id) ON DELETE SET NULL;

ALTER TABLE public.delivery_location_updates
  ADD COLUMN IF NOT EXISTS accuracy_m DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS hub_shop_id UUID REFERENCES public.shops(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_delivery_loc_hub_time
  ON public.delivery_location_updates (hub_shop_id, recorded_at DESC);

-- Runs are created before their fulfillments are linked, so stamp the hub and
-- town on the run as soon as the first order leg is attached. This keeps
-- Realtime filters ("one channel per hub") and town-scoped staff reads correct.
CREATE OR REPLACE FUNCTION public.trg_delivery_run_fulfillment_hub()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.delivery_runs dr
  SET hub_shop_id = COALESCE(dr.hub_shop_id, o.shop_id),
      town_id = COALESCE(dr.town_id, o.town_id)
  FROM public.order_fulfillments f
  JOIN public.orders o ON o.id = f.order_id
  JOIN public.shops s ON s.id = o.shop_id AND s.is_hub = true
  WHERE f.id = NEW.fulfillment_id
    AND dr.id = NEW.run_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_delivery_run_fulfillment_hub
  ON public.delivery_run_fulfillments;
CREATE TRIGGER trg_delivery_run_fulfillment_hub
  AFTER INSERT ON public.delivery_run_fulfillments
  FOR EACH ROW EXECUTE FUNCTION public.trg_delivery_run_fulfillment_hub();

-- Backfill runs created before this migration.
UPDATE public.delivery_runs dr
SET hub_shop_id = src.shop_id,
    town_id = COALESCE(dr.town_id, src.town_id)
FROM (
  SELECT DISTINCT ON (drf.run_id)
    drf.run_id,
    o.shop_id,
    o.town_id
  FROM public.delivery_run_fulfillments drf
  JOIN public.order_fulfillments f ON f.id = drf.fulfillment_id
  JOIN public.orders o ON o.id = f.order_id
  JOIN public.shops s ON s.id = o.shop_id AND s.is_hub = true
) src
WHERE dr.id = src.run_id
  AND dr.hub_shop_id IS NULL;

-- ----------------------------------------------------------------------------
-- 5. SUPPORTING TABLES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.geocode_cache (
  query_key TEXT PRIMARY KEY,
  result JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.location_consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.maintenance_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job TEXT NOT NULL,
  deleted_count BIGINT NOT NULL DEFAULT 0,
  ran_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.location_consents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS location_consents_own ON public.location_consents;
CREATE POLICY location_consents_own ON public.location_consents
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

GRANT SELECT, INSERT, UPDATE ON public.location_consents TO authenticated;

-- Cache is server-only (Edge Function service role).
ALTER TABLE public.geocode_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.geocode_cache FROM anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6. PILOT SEED: OORULO MAKTHAL HUB
-- ----------------------------------------------------------------------------
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
VALUES (
  'b1000000-0000-4000-8000-0000000000f4',
  '00000000-0000-0000-0000-000000000000',
  'authenticated',
  'authenticated',
  'hub.makthal@oorulo.local',
  crypt('HubOwnerPass!2026', gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"full_name":"OoruLo Makthal Hub","phone":"+919848099904","role":"SELLER"}'::jsonb,
  now(),
  now()
)
ON CONFLICT (id) DO NOTHING;

-- The handle_new_user trigger normally creates this; keep it idempotent.
INSERT INTO public.profiles (id, full_name, phone, role, preferred_town_id)
VALUES (
  'b1000000-0000-4000-8000-0000000000f4',
  'OoruLo Makthal Hub',
  '+919848099904',
  'SELLER',
  'a1000000-0000-4000-8000-000000000004'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.shops (
  id, owner_id, town_id, name, slug, shop_kind, category, description,
  phone_whatsapp, address_line, location, delivery_radius_meters,
  min_order_paise, delivery_fee_paise,
  is_open, is_verified, is_hub
)
VALUES (
  'c1000000-0000-4000-8000-0000000000f4',
  'b1000000-0000-4000-8000-0000000000f4',
  'a1000000-0000-4000-8000-000000000004',
  'OoruLo Makthal',
  'oorulo-makthal',
  'HYBRID',
  'OoruLo Store',
  'Your Ooru''s superfast store, delivered within 5 km.',
  '919848099904',
  'Main Bazar Road, Makthal',
  ST_SetSRID(ST_MakePoint(77.5133, 16.5011), 4326)::geography,
  5000,
  20000,
  2000,
  true,
  true,
  true
)
ON CONFLICT (id) DO UPDATE SET
  is_hub = true,
  delivery_radius_meters = EXCLUDED.delivery_radius_meters,
  min_order_paise = EXCLUDED.min_order_paise,
  delivery_fee_paise = EXCLUDED.delivery_fee_paise,
  location = EXCLUDED.location;

INSERT INTO public.warehouses (
  id, town_id, code, name, address, location, is_operational, is_central, hub_shop_id
)
VALUES (
  'e1000000-0000-4000-8000-000000000004',
  'a1000000-0000-4000-8000-000000000004',
  'OORULO-MAKTHAL-HUB',
  'OoruLo Makthal Hub',
  'Main Bazar Road, Makthal',
  ST_SetSRID(ST_MakePoint(77.5133, 16.5011), 4326)::geography,
  true,
  false,
  'c1000000-0000-4000-8000-0000000000f4'
)
ON CONFLICT (code) DO UPDATE SET
  town_id = EXCLUDED.town_id,
  location = EXCLUDED.location,
  is_operational = true,
  is_central = false,
  hub_shop_id = EXCLUDED.hub_shop_id;

-- ----------------------------------------------------------------------------
-- 6a. HUB CATALOGUE: OORULO MAKTHAL HUB LISTINGS (grocery + food)
-- ----------------------------------------------------------------------------
-- All listings are owned by the hub shop so create_order_v3 accepts them.
-- Food listings use a category containing 'food' so service_slug resolves to 'food'.
INSERT INTO public.listings (
  id,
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
  service_duration_mins,
  image_url,
  is_available,
  is_featured,
  featured_until
)
VALUES
  -- Grocery (PRODUCT, non-food category -> service_slug 'grocery')
  (
    'd1000000-0000-4000-8000-000000000201',
    'c1000000-0000-4000-8000-0000000000f4',
    'a1000000-0000-4000-8000-000000000004',
    'PRODUCT',
    'Telangana Sona Rice (10 kg)',
    'Low-GI aged Sona Masoori rice from Narayanpet mills.',
    'Groceries',
    62000,
    68000,
    '10 kg bag',
    25,
    NULL,
    '/images/grocery/rice-sona.webp',
    true,
    true,
    now() + interval '30 days'
  ),
  (
    'd1000000-0000-4000-8000-000000000202',
    'c1000000-0000-4000-8000-0000000000f4',
    'a1000000-0000-4000-8000-000000000004',
    'PRODUCT',
    'Cold-Pressed Groundnut Oil (1 L)',
    'Pure unrefined local groundnut oil for daily cooking.',
    'Groceries',
    23500,
    26000,
    '1 L bottle',
    18,
    NULL,
    '/images/grocery/cooking-oil.webp',
    true,
    false,
    NULL
  ),
  (
    'd1000000-0000-4000-8000-000000000203',
    'c1000000-0000-4000-8000-0000000000f4',
    'a1000000-0000-4000-8000-000000000004',
    'PRODUCT',
    'Toor Dal Unpolished (1 kg)',
    'Farm-cleaned red gram dal, high protein.',
    'Groceries',
    15800,
    17500,
    '1 kg pack',
    30,
    NULL,
    '/images/grocery/pulses-dal.webp',
    true,
    false,
    NULL
  ),
  (
    'd1000000-0000-4000-8000-000000000204',
    'c1000000-0000-4000-8000-0000000000f4',
    'a1000000-0000-4000-8000-000000000004',
    'PRODUCT',
    'Nandini GoodLife Milk (500 ml)',
    'Pasteurized UHT toned milk in a hygienic stand-up pack.',
    'Dairy & Bakery',
    2700,
    NULL,
    '500 ml pack',
    40,
    NULL,
    '/images/grocery/item-milk.webp',
    true,
    false,
    NULL
  ),
  -- Food (PRODUCT, category contains 'food' -> service_slug 'food')
  (
    'd1000000-0000-4000-8000-000000000211',
    'c1000000-0000-4000-8000-0000000000f4',
    'a1000000-0000-4000-8000-000000000004',
    'PRODUCT',
    'Ghee Roast Masala Dosa',
    'Crispy golden dosa roasted in pure cow ghee with spiced potato masala & 2 chutneys.',
    'South Indian Food',
    9500,
    11500,
    '1 plate',
    20,
    NULL,
    '/images/grocery/bakery-snacks.webp',
    true,
    true,
    now() + interval '30 days'
  ),
  (
    'd1000000-0000-4000-8000-000000000212',
    'c1000000-0000-4000-8000-0000000000f4',
    'a1000000-0000-4000-8000-000000000004',
    'PRODUCT',
    'Hyderabadi Chicken Dum Biryani',
    'Long-grain saffron basmati rice slow-cooked on dum with marinated chicken.',
    'South Indian Food',
    22900,
    26900,
    '1 plate',
    15,
    NULL,
    '/images/grocery/spices-masala.webp',
    true,
    false,
    NULL
  ),
  (
    'd1000000-0000-4000-8000-000000000213',
    'c1000000-0000-4000-8000-0000000000f4',
    'a1000000-0000-4000-8000-000000000004',
    'PRODUCT',
    'Special Kaju Paneer Dum Biryani',
    'Fragrant dum biryani layered with roasted cashews, malai paneer & raita.',
    'South Indian Food',
    19900,
    23500,
    '1 plate',
    15,
    NULL,
    '/images/grocery/dairy-paneer.webp',
    true,
    false,
    NULL
  )
ON CONFLICT (id, town_id) DO UPDATE SET
  shop_id = EXCLUDED.shop_id,
  title = EXCLUDED.title,
  description = EXCLUDED.description,
  category = EXCLUDED.category,
  price_paise = EXCLUDED.price_paise,
  mrp_paise = EXCLUDED.mrp_paise,
  unit_label = EXCLUDED.unit_label,
  stock_qty = EXCLUDED.stock_qty,
  image_url = EXCLUDED.image_url,
  is_available = EXCLUDED.is_available,
  is_featured = EXCLUDED.is_featured,
  featured_until = EXCLUDED.featured_until;

-- Existing marketplace shops stay in the database for seller/admin history but
-- are not the hub. The customer path filters on shops.is_hub = true.

-- ----------------------------------------------------------------------------
-- 7. ADDRESS DELIVERABILITY -> HUB SHOP
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_buyer_address_deliverability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_point GEOGRAPHY;
  v_ok BOOLEAN;
BEGIN
  IF NEW.lat IS NULL OR NEW.lng IS NULL THEN
    NEW.is_deliverable := true;
    RETURN NEW;
  END IF;

  v_point := ST_SetSRID(ST_MakePoint(NEW.lng, NEW.lat), 4326)::geography;
  NEW.drop_location := v_point;

  SELECT bool_or(ST_DWithin(s.location, v_point, s.delivery_radius_meters))
  INTO v_ok
  FROM public.shops s
  WHERE s.is_hub = true
    AND s.deleted_at IS NULL
    AND s.location IS NOT NULL
    AND (NEW.town_id IS NULL OR s.town_id = NEW.town_id);

  -- Cache only; ordering always re-runs check_eligibility.
  NEW.is_deliverable := COALESCE(v_ok, false);
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. CHECK ELIGIBILITY
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_eligibility(
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_accuracy_m DOUBLE PRECISION,
  p_town_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hub RECORD;
  v_point GEOGRAPHY;
  v_distance DOUBLE PRECISION;
  v_now_ist TIME;
  v_reason TEXT := NULL;
BEGIN
  IF p_lat IS NULL OR p_lng IS NULL
     OR p_lat < -90 OR p_lat > 90
     OR p_lng < -180 OR p_lng > 180 THEN
    RETURN jsonb_build_object('eligible', false, 'reason', 'weak_fix', 'browsing_allowed', false);
  END IF;

  v_point := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography;

  SELECT s.*, ST_Distance(s.location, v_point) AS distance_m
  INTO v_hub
  FROM public.shops s
  WHERE s.is_hub = true
    AND s.deleted_at IS NULL
    AND s.location IS NOT NULL
    AND (p_town_id IS NULL OR s.town_id = p_town_id)
  ORDER BY s.location <-> v_point
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('eligible', false, 'reason', 'no_hub', 'browsing_allowed', false);
  END IF;

  v_distance := v_hub.distance_m;

  IF p_accuracy_m IS NULL OR p_accuracy_m > 100 THEN
    v_reason := 'weak_fix';
  ELSIF v_hub.service_zone IS NOT NULL
        AND NOT ST_Contains(v_hub.service_zone::geometry, v_point::geometry) THEN
    v_reason := 'outside_area';
  ELSIF v_distance > v_hub.delivery_radius_meters THEN
    v_reason := 'outside_area';
  ELSIF v_hub.is_open = false THEN
    v_reason := 'paused';
  ELSE
    v_now_ist := (now() AT TIME ZONE 'Asia/Kolkata')::time;
    IF v_now_ist < v_hub.opens_at OR v_now_ist > v_hub.closes_at THEN
      v_reason := 'outside_hours';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'eligible', (v_reason IS NULL),
    'reason', v_reason,
    'hub_shop_id', v_hub.id,
    'hub_name', v_hub.name,
    'distance_m', round(v_distance::numeric, 1),
    'radius_m', v_hub.delivery_radius_meters,
    'opens_at', v_hub.opens_at,
    'closes_at', v_hub.closes_at,
    'browsing_allowed', (v_reason = 'outside_hours')
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_eligibility(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, UUID)
  TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 9. PATCH create_order_atomic_v2 TO READ THE HUB SHOP
--    (radius, hours and pause come from the hub shop when it is passed)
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

    -- Hub orders may only contain the hub shop's own listings. Third-party
    -- marketplace rows stay in the DB but cannot be sold through the hub.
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

  -- Remove default placeholder fulfillment created by trigger if we're inserting exact legs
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


-- ----------------------------------------------------------------------------
-- 10. CREATE ORDER V3 (server-side eligibility)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order_v3(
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
  p_service_slot TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hub RECORD;
  v_point GEOGRAPHY;
  v_drop GEOGRAPHY;
  v_now_ist TIME;
  v_result JSONB;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT s.*
  INTO v_hub
  FROM public.shops s
  WHERE s.is_hub = true
    AND s.town_id = p_town_id
    AND s.deleted_at IS NULL
    AND s.location IS NOT NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No OoruLo hub is configured for this town' USING ERRCODE = 'P0020';
  END IF;

  IF p_device_accuracy_m IS NULL OR p_device_accuracy_m > 100 THEN
    RAISE EXCEPTION 'Improve location accuracy and retry' USING ERRCODE = 'P0019';
  END IF;

  IF p_device_lat IS NULL OR p_device_lng IS NULL
     OR p_device_lat < -90 OR p_device_lat > 90
     OR p_device_lng < -180 OR p_device_lng > 180 THEN
    RAISE EXCEPTION 'Location is required to place an order' USING ERRCODE = 'P0019';
  END IF;

  v_point := ST_SetSRID(ST_MakePoint(p_device_lng, p_device_lat), 4326)::geography;

  IF v_hub.service_zone IS NOT NULL
     AND NOT ST_Contains(v_hub.service_zone::geometry, v_point::geometry) THEN
    RAISE EXCEPTION 'We do not deliver to your location yet' USING ERRCODE = 'P0016';
  ELSIF NOT ST_DWithin(v_hub.location, v_point, v_hub.delivery_radius_meters) THEN
    RAISE EXCEPTION 'We do not deliver to your location yet' USING ERRCODE = 'P0016';
  END IF;

  IF v_hub.is_open = false THEN
    RAISE EXCEPTION 'OoruLo is temporarily unavailable' USING ERRCODE = 'P0018';
  END IF;

  v_now_ist := (now() AT TIME ZONE 'Asia/Kolkata')::time;
  IF (v_now_ist < v_hub.opens_at OR v_now_ist > v_hub.closes_at)
     AND NOT public.has_exact_role(ARRAY['SUPER_ADMIN'], p_town_id) THEN
    RAISE EXCEPTION 'Ordering opens at %', to_char(v_hub.opens_at, 'HH24:MI')
      USING ERRCODE = 'P0017';
  END IF;

  IF p_drop_lat IS NULL OR p_drop_lng IS NULL
     OR p_drop_lat < -90 OR p_drop_lat > 90
     OR p_drop_lng < -180 OR p_drop_lng > 180 THEN
    RAISE EXCEPTION 'Confirm your drop point before ordering' USING ERRCODE = 'P0016';
  END IF;

  v_drop := ST_SetSRID(ST_MakePoint(p_drop_lng, p_drop_lat), 4326)::geography;
  IF NOT ST_DWithin(v_hub.location, v_drop, v_hub.delivery_radius_meters) THEN
    RAISE EXCEPTION 'This spot is outside our delivery area' USING ERRCODE = 'P0016';
  END IF;

  v_result := public.create_order_atomic_v2(
    p_town_id,
    v_hub.id,
    p_payment_method,
    p_delivery_address,
    p_drop_lat,
    p_drop_lng,
    p_buyer_phone,
    p_items,
    p_notes,
    p_coupon_code
  );

  UPDATE public.orders
  SET device_lat = p_device_lat,
      device_lng = p_device_lng,
      device_accuracy_m = p_device_accuracy_m,
      eligibility_result = 'eligible',
      eligibility_checked_at = now(),
      service_slot = COALESCE(p_service_slot, service_slot)
  WHERE id = (v_result->>'id')::uuid;

  IF p_address_id IS NOT NULL THEN
    UPDATE public.buyer_addresses
    SET lat = p_drop_lat,
        lng = p_drop_lng,
        drop_location = v_drop,
        last_check_result = 'eligible',
        eligibility_checked_at = now()
    WHERE id = p_address_id AND user_id = auth.uid();
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.create_order_atomic(UUID, UUID, JSONB, public.payment_method, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_order_atomic(UUID, UUID, JSONB, public.payment_method, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_order_atomic_v2(UUID, UUID, public.payment_method, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, JSONB, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_order_v3(
  UUID, public.payment_method, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION,
  DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, JSONB, TEXT, TEXT, UUID, TEXT
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.create_order_v3(
  UUID, public.payment_method, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION,
  DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, JSONB, TEXT, TEXT, UUID, TEXT
) TO authenticated;

-- ----------------------------------------------------------------------------
-- 11. RIDER LOCATION REPORTING
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_rider_location(
  p_run_id UUID,
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_accuracy_m DOUBLE PRECISION DEFAULT NULL,
  p_recorded_at TIMESTAMPTZ DEFAULT now()
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_partner_id UUID;
  v_hub_shop_id UUID;
BEGIN
  SELECT id INTO v_partner_id
  FROM public.delivery_partners
  WHERE user_id = auth.uid();

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery partner profile not found' USING ERRCODE = '42501';
  END IF;

  SELECT dr.hub_shop_id INTO v_hub_shop_id
  FROM public.delivery_runs dr
  WHERE dr.id = p_run_id
    AND dr.delivery_partner_id = v_partner_id
    AND dr.status IN ('ASSIGNED', 'ACCEPTED', 'PICKED_UP', 'IN_TRANSIT');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Run is not active or is not assigned to you' USING ERRCODE = '42501';
  END IF;

  IF p_lat IS NULL OR p_lng IS NULL
     OR p_lat < -90 OR p_lat > 90
     OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'Invalid coordinates' USING ERRCODE = '22023';
  END IF;

  IF p_accuracy_m IS NOT NULL AND p_accuracy_m > 100 THEN
    RAISE EXCEPTION 'Weak GPS fix' USING ERRCODE = 'P0019';
  END IF;

  IF p_recorded_at > now() + INTERVAL '2 minutes' THEN
    RAISE EXCEPTION 'Location timestamp is in the future' USING ERRCODE = '22023';
  END IF;

  UPDATE public.delivery_partners
  SET current_location = ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
      last_seen_at = now(),
      updated_at = now()
  WHERE id = v_partner_id;

  INSERT INTO public.delivery_location_updates (
    run_id, delivery_partner_id, lat, lng, accuracy_m, hub_shop_id, recorded_at
  ) VALUES (
    p_run_id, v_partner_id, p_lat, p_lng, p_accuracy_m, v_hub_shop_id,
    COALESCE(p_recorded_at, now())
  );
END;
$$;

REVOKE ALL ON FUNCTION public.report_rider_location(
  UUID, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TIMESTAMPTZ
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.report_rider_location(
  UUID, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TIMESTAMPTZ
) TO authenticated;

-- ----------------------------------------------------------------------------
-- 12. SEC-02: TOWN-SCOPED STAFF READS
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Staff read inventory" ON public.inventory;
CREATE POLICY "Staff read inventory" ON public.inventory
  FOR SELECT TO authenticated
  USING (public.has_exact_role(
    ARRAY['SUPER_ADMIN','ADMIN','OPERATIONS_MANAGER','CATALOG_MANAGER','INVENTORY_MANAGER','WAREHOUSE_MANAGER','PICKER_PACKER'],
    (SELECT w.town_id FROM public.warehouses w WHERE w.id = inventory.warehouse_id)
  ));

DROP POLICY IF EXISTS "Staff read stock_movements" ON public.stock_movements;
CREATE POLICY "Staff read stock_movements" ON public.stock_movements
  FOR SELECT TO authenticated
  USING (public.has_exact_role(
    ARRAY['SUPER_ADMIN','ADMIN','OPERATIONS_MANAGER','CATALOG_MANAGER','INVENTORY_MANAGER','WAREHOUSE_MANAGER','PICKER_PACKER'],
    (SELECT w.town_id FROM public.warehouses w WHERE w.id = stock_movements.warehouse_id)
  ));

DROP POLICY IF EXISTS "Delivery runs scoped access" ON public.delivery_runs;
CREATE POLICY "Delivery runs scoped access" ON public.delivery_runs
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.delivery_partners dp
      WHERE dp.id = delivery_runs.delivery_partner_id AND dp.user_id = auth.uid()
    )
    OR public.has_exact_role(
      ARRAY['SUPER_ADMIN','ADMIN','DELIVERY_SUPERVISOR','OPERATIONS_MANAGER','WAREHOUSE_MANAGER'],
      delivery_runs.town_id
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.delivery_partners dp
      WHERE dp.id = delivery_runs.delivery_partner_id AND dp.user_id = auth.uid()
    )
    OR public.has_exact_role(
      ARRAY['SUPER_ADMIN','ADMIN','DELIVERY_SUPERVISOR','OPERATIONS_MANAGER'],
      delivery_runs.town_id
    )
  );

-- SEC-01 follow-up: staff reads of rider points are town-scoped too.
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
    OR public.has_exact_role(
      ARRAY['SUPER_ADMIN','ADMIN','OPERATIONS_MANAGER','DELIVERY_SUPERVISOR'],
      (SELECT s.town_id FROM public.shops s WHERE s.id = delivery_location_updates.hub_shop_id)
    )
  );

-- SEC-03: buyers must be able to read their own fulfillment legs and run links.
-- Without these, both the tracking query and the location policy above resolve
-- to zero rows because RLS also applies inside policy subqueries.
DROP POLICY IF EXISTS "Buyers read their fulfillments" ON public.order_fulfillments;
CREATE POLICY "Buyers read their fulfillments" ON public.order_fulfillments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_fulfillments.order_id
        AND o.buyer_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Buyers read their run links" ON public.delivery_run_fulfillments;
CREATE POLICY "Buyers read their run links" ON public.delivery_run_fulfillments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.order_fulfillments f
      JOIN public.orders o ON o.id = f.order_id
      WHERE f.id = delivery_run_fulfillments.fulfillment_id
        AND o.buyer_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 13. RETENTION JOB (7 days rider points, 30 days geocode cache)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_map_retention()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_points BIGINT := 0;
  v_cache BIGINT := 0;
BEGIN
  WITH deleted AS (
    DELETE FROM public.delivery_location_updates
    WHERE recorded_at < now() - INTERVAL '7 days'
    RETURNING 1
  )
  SELECT count(*) INTO v_points FROM deleted;

  WITH deleted AS (
    DELETE FROM public.geocode_cache
    WHERE created_at < now() - INTERVAL '30 days'
    RETURNING 1
  )
  SELECT count(*) INTO v_cache FROM deleted;

  INSERT INTO public.maintenance_log (job, deleted_count)
  VALUES ('rider_location_retention', v_points), ('geocode_cache_cleanup', v_cache);
END;
$$;

REVOKE ALL ON FUNCTION public.run_map_retention() FROM PUBLIC;

ALTER TABLE public.maintenance_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.maintenance_log FROM anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid)
    FROM cron.job
    WHERE jobname = 'oorulo-map-retention';

    PERFORM cron.schedule(
      'oorulo-map-retention',
      '15 3 * * *',
      'SELECT public.run_map_retention();'
    );
    RAISE NOTICE 'Scheduled oorulo-map-retention';
  ELSE
    RAISE NOTICE 'pg_cron not installed; retention job not scheduled';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Retention scheduling skipped: %', SQLERRM;
END;
$$;
