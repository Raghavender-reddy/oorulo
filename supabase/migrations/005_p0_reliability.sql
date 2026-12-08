-- ============================================================================
-- 005_p0_reliability.sql
-- P0 Reliability & Grocery Conversion Upgrades:
--   1. Order idempotency_key (prevents duplicate orders on double-tap/retry)
--   2. Delivery radius enforcement in create_order_atomic (P0005)
--   3. Saved customer addresses table (buyer_addresses) + RLS + GRANTs
--   4. Consistent PostGIS radius filtering in get_nearby_shops & get_nearby_listings
--      even when buyer GPS is unavailable (uses town.center as reference)
-- ============================================================================

-- 1. Order Idempotency Key
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS idempotency_key UUID;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_buyer_idempotency
  ON public.orders (buyer_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 2. Saved Buyer Delivery Addresses
CREATE TABLE IF NOT EXISTS public.buyer_addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'Home' CHECK (char_length(trim(label)) BETWEEN 1 AND 40),
  address_line TEXT NOT NULL CHECK (char_length(trim(address_line)) BETWEEN 5 AND 300),
  landmark TEXT,
  phone TEXT NOT NULL CHECK (char_length(trim(phone)) BETWEEN 10 AND 16),
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_buyer_addresses_user_created
  ON public.buyer_addresses (user_id, is_default DESC, created_at DESC);

DROP TRIGGER IF EXISTS trg_buyer_addresses_updated_at ON public.buyer_addresses;
CREATE TRIGGER trg_buyer_addresses_updated_at
  BEFORE UPDATE ON public.buyer_addresses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.buyer_addresses TO authenticated;

ALTER TABLE public.buyer_addresses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS buyer_addresses_manage_own ON public.buyer_addresses;
CREATE POLICY buyer_addresses_manage_own ON public.buyer_addresses
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 3. Consistent PostGIS radius check in get_nearby_listings & get_nearby_shops
CREATE OR REPLACE FUNCTION public.get_nearby_listings(
  p_town_id UUID,
  p_lat DOUBLE PRECISION DEFAULT NULL,
  p_lng DOUBLE PRECISION DEFAULT NULL,
  p_radius_meters INT DEFAULT 10000,
  p_listing_type public.listing_type DEFAULT NULL,
  p_category TEXT DEFAULT NULL,
  p_search TEXT DEFAULT NULL,
  p_limit INT DEFAULT 30,
  p_offset INT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ref_point GEOGRAPHY;
  v_effective_radius INT;
  v_search_term TEXT;
  v_items JSONB;
  v_total_count INT;
BEGIN
  v_effective_radius := GREATEST(COALESCE(p_radius_meters, 10000), 500);
  v_search_term := NULLIF(trim(COALESCE(p_search, '')), '');

  IF p_lat IS NOT NULL AND p_lng IS NOT NULL THEN
    v_ref_point := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography;
  ELSE
    SELECT t.center INTO v_ref_point
    FROM public.towns t
    WHERE t.id = p_town_id;
  END IF;

  IF v_ref_point IS NULL THEN
    RETURN jsonb_build_object('items', '[]'::jsonb, 'total_count', 0);
  END IF;

  WITH filtered AS (
    SELECT
      l.id,
      l.shop_id,
      l.town_id,
      l.listing_type,
      l.title,
      l.description,
      l.category,
      l.price_paise,
      l.mrp_paise,
      l.unit_label,
      l.stock_qty,
      l.service_duration_mins,
      l.image_url,
      l.is_available,
      (l.is_featured AND (l.featured_until IS NULL OR l.featured_until > now())) AS listing_is_featured,
      (s.is_featured AND (s.featured_until IS NULL OR s.featured_until > now())) AS shop_is_featured,
      l.created_at,
      s.name AS shop_name,
      s.slug AS shop_slug,
      s.shop_kind,
      s.category AS shop_category,
      s.phone_whatsapp AS shop_phone_whatsapp,
      s.upi_id AS shop_upi_id,
      s.address_line AS shop_address_line,
      s.landmark AS shop_landmark,
      s.delivery_radius_meters AS shop_delivery_radius_meters,
      s.min_order_paise AS shop_min_order_paise,
      COALESCE(s.delivery_fee_paise, t.default_delivery_fee_paise) AS shop_delivery_fee_paise,
      s.is_open AS shop_is_open,
      s.is_verified AS shop_is_verified,
      s.avg_rating AS shop_avg_rating,
      s.review_count AS shop_review_count,
      ST_Y(s.location::geometry) AS shop_lat,
      ST_X(s.location::geometry) AS shop_lng,
      ROUND((ST_Distance(s.location, v_ref_point) / 1000.0)::numeric, 2)::double precision AS distance_km,
      ST_Distance(s.location, v_ref_point) AS distance_meters
    FROM public.listings l
    JOIN public.shops s
      ON s.id = l.shop_id
     AND s.town_id = l.town_id
    JOIN public.towns t
      ON t.id = s.town_id
    WHERE l.town_id = p_town_id
      AND l.deleted_at IS NULL
      AND s.deleted_at IS NULL
      AND l.is_available = true
      AND ST_DWithin(s.location, v_ref_point, v_effective_radius)
      AND (p_listing_type IS NULL OR l.listing_type = p_listing_type)
      AND (p_category IS NULL OR trim(p_category) = '' OR l.category = p_category)
      AND (
        v_search_term IS NULL
        OR l.title ILIKE '%' || v_search_term || '%'
        OR s.name ILIKE '%' || v_search_term || '%'
        OR COALESCE(l.description, '') ILIKE '%' || v_search_term || '%'
      )
  ),
  counted AS (
    SELECT COUNT(*)::int AS total_count FROM filtered
  ),
  paged AS (
    SELECT *
    FROM filtered
    ORDER BY
      (CASE
        WHEN listing_is_featured THEN 0
        WHEN shop_is_featured THEN 1
        ELSE 2
      END) ASC,
      shop_is_open DESC,
      distance_meters ASC,
      created_at DESC
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 30), 100))
    OFFSET GREATEST(0, COALESCE(p_offset, 0))
  )
  SELECT
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', p.id,
            'shop_id', p.shop_id,
            'town_id', p.town_id,
            'listing_type', p.listing_type,
            'title', p.title,
            'description', p.description,
            'category', p.category,
            'price_paise', p.price_paise,
            'mrp_paise', p.mrp_paise,
            'unit_label', p.unit_label,
            'stock_qty', p.stock_qty,
            'service_duration_mins', p.service_duration_mins,
            'image_url', p.image_url,
            'is_available', p.is_available,
            'is_featured', (p.listing_is_featured OR p.shop_is_featured),
            'created_at', p.created_at,
            'shop_name', p.shop_name,
            'shop_slug', p.shop_slug,
            'shop_kind', p.shop_kind,
            'shop_category', p.shop_category,
            'shop_phone_whatsapp', p.shop_phone_whatsapp,
            'shop_upi_id', p.shop_upi_id,
            'shop_address_line', p.shop_address_line,
            'shop_landmark', p.shop_landmark,
            'shop_delivery_radius_meters', p.shop_delivery_radius_meters,
            'shop_min_order_paise', p.shop_min_order_paise,
            'shop_delivery_fee_paise', p.shop_delivery_fee_paise,
            'shop_is_open', p.shop_is_open,
            'shop_is_verified', p.shop_is_verified,
            'shop_avg_rating', p.shop_avg_rating::double precision,
            'shop_review_count', p.shop_review_count,
            'shop_lat', p.shop_lat,
            'shop_lng', p.shop_lng,
            'distance_km', p.distance_km
          )
        )
        FROM paged p
      ),
      '[]'::jsonb
    ),
    (SELECT total_count FROM counted)
  INTO v_items, v_total_count;

  RETURN jsonb_build_object(
    'items', v_items,
    'total_count', COALESCE(v_total_count, 0)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_nearby_shops(
  p_town_id UUID,
  p_lat DOUBLE PRECISION DEFAULT NULL,
  p_lng DOUBLE PRECISION DEFAULT NULL,
  p_radius_meters INT DEFAULT 10000,
  p_category TEXT DEFAULT NULL,
  p_shop_kind public.shop_kind DEFAULT NULL,
  p_search TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ref_point GEOGRAPHY;
  v_effective_radius INT;
  v_search_term TEXT;
  v_shops JSONB;
BEGIN
  v_effective_radius := GREATEST(COALESCE(p_radius_meters, 10000), 500);
  v_search_term := NULLIF(trim(COALESCE(p_search, '')), '');

  IF p_lat IS NOT NULL AND p_lng IS NOT NULL THEN
    v_ref_point := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography;
  ELSE
    SELECT t.center INTO v_ref_point
    FROM public.towns t
    WHERE t.id = p_town_id;
  END IF;

  IF v_ref_point IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'owner_id', s.owner_id,
        'town_id', s.town_id,
        'name', s.name,
        'slug', s.slug,
        'shop_kind', s.shop_kind,
        'category', s.category,
        'description', s.description,
        'phone_whatsapp', s.phone_whatsapp,
        'upi_id', s.upi_id,
        'address_line', s.address_line,
        'landmark', s.landmark,
        'lat', ST_Y(s.location::geometry),
        'lng', ST_X(s.location::geometry),
        'delivery_radius_meters', s.delivery_radius_meters,
        'min_order_paise', s.min_order_paise,
        'delivery_fee_paise', COALESCE(s.delivery_fee_paise, t.default_delivery_fee_paise),
        'is_open', s.is_open,
        'is_verified', s.is_verified,
        'is_featured', (s.is_featured AND (s.featured_until IS NULL OR s.featured_until > now())),
        'cover_image_url', s.cover_image_url,
        'avg_rating', s.avg_rating::double precision,
        'review_count', s.review_count,
        'distance_km', ROUND((ST_Distance(s.location, v_ref_point) / 1000.0)::numeric, 2)::double precision
      )
      ORDER BY
        (s.is_featured AND (s.featured_until IS NULL OR s.featured_until > now())) DESC,
        s.is_open DESC,
        ST_Distance(s.location, v_ref_point) ASC
    ),
    '[]'::jsonb
  )
  INTO v_shops
  FROM public.shops s
  JOIN public.towns t ON t.id = s.town_id
  WHERE s.town_id = p_town_id
    AND s.deleted_at IS NULL
    AND ST_DWithin(s.location, v_ref_point, v_effective_radius)
    AND (p_category IS NULL OR trim(p_category) = '' OR s.category = p_category)
    AND (p_shop_kind IS NULL OR s.shop_kind = p_shop_kind)
    AND (
      v_search_term IS NULL
      OR s.name ILIKE '%' || v_search_term || '%'
      OR COALESCE(s.description, '') ILIKE '%' || v_search_term || '%'
    );

  RETURN v_shops;
END;
$$;

-- 4. Idempotent + Radius-Guarded create_order_atomic
CREATE OR REPLACE FUNCTION public.create_order_atomic(
  p_town_id UUID,
  p_shop_id UUID,
  p_items JSONB,
  p_payment_method public.payment_method,
  p_delivery_address TEXT,
  p_buyer_phone TEXT,
  p_delivery_lat DOUBLE PRECISION DEFAULT NULL,
  p_delivery_lng DOUBLE PRECISION DEFAULT NULL,
  p_service_slot TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_idempotency_key UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_buyer_id UUID;
  v_existing_order public.orders%ROWTYPE;
  v_existing_shop public.shops%ROWTYPE;
  v_existing_items JSONB;
  v_shop RECORD;
  v_req RECORD;
  v_listing public.listings%ROWTYPE;
  v_resolved_items JSONB := '[]'::jsonb;
  v_subtotal_paise BIGINT := 0;
  v_delivery_fee_paise BIGINT := 0;
  v_commission_paise BIGINT := 0;
  v_total_paise BIGINT := 0;
  v_line_total BIGINT := 0;
  v_order_id UUID;
  v_order_number TEXT;
  v_delivery_geog GEOGRAPHY;
  v_created_at TIMESTAMPTZ;
BEGIN
  v_buyer_id := auth.uid();
  IF v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to place an order' USING ERRCODE = '42501';
  END IF;

  -- Idempotency fast-path: prevent duplicate orders on network retries / double-taps
  IF p_idempotency_key IS NOT NULL THEN
    SELECT *
    INTO v_existing_order
    FROM public.orders o
    WHERE o.buyer_id = v_buyer_id
      AND o.idempotency_key = p_idempotency_key;

    IF FOUND THEN
      SELECT * INTO v_existing_shop FROM public.shops WHERE id = v_existing_order.shop_id;
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'listing_id', oi.listing_id,
            'listing_type', oi.listing_type,
            'title_snapshot', oi.title_snapshot,
            'unit_price_paise', oi.unit_price_paise,
            'qty', oi.qty,
            'line_total_paise', oi.line_total_paise
          )
          ORDER BY oi.id ASC
        ),
        '[]'::jsonb
      )
      INTO v_existing_items
      FROM public.order_items oi
      WHERE oi.order_id = v_existing_order.id;

      RETURN jsonb_build_object(
        'id', v_existing_order.id,
        'order_number', v_existing_order.order_number,
        'town_id', v_existing_order.town_id,
        'buyer_id', v_existing_order.buyer_id,
        'shop_id', v_existing_order.shop_id,
        'status', v_existing_order.status,
        'payment_method', v_existing_order.payment_method,
        'payment_status', v_existing_order.payment_status,
        'subtotal_paise', v_existing_order.subtotal_paise,
        'delivery_fee_paise', v_existing_order.delivery_fee_paise,
        'commission_paise', v_existing_order.commission_paise,
        'total_paise', v_existing_order.total_paise,
        'delivery_address', v_existing_order.delivery_address,
        'buyer_phone', v_existing_order.buyer_phone,
        'service_slot', v_existing_order.service_slot,
        'notes', v_existing_order.notes,
        'created_at', v_existing_order.created_at,
        'items', v_existing_items,
        'shop', jsonb_build_object(
          'id', v_existing_shop.id,
          'name', v_existing_shop.name,
          'slug', v_existing_shop.slug,
          'phone_whatsapp', v_existing_shop.phone_whatsapp,
          'upi_id', v_existing_shop.upi_id,
          'address_line', v_existing_shop.address_line
        )
      );
    END IF;
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Order must contain at least one item' USING ERRCODE = '22023';
  END IF;

  IF NULLIF(trim(COALESCE(p_delivery_address, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Delivery or service address is required' USING ERRCODE = '22023';
  END IF;

  IF NULLIF(trim(COALESCE(p_buyer_phone, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Phone number is required' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_items) AS elem
    WHERE (elem->>'listing_id') IS NULL
       OR COALESCE((elem->>'qty')::int, 0) <= 0
  ) THEN
    RAISE EXCEPTION 'Every order item must specify a valid listing_id and positive qty'
      USING ERRCODE = '22023';
  END IF;

  SELECT
    s.*,
    t.default_delivery_fee_paise,
    t.free_delivery_above_paise,
    t.commission_bps
  INTO v_shop
  FROM public.shops s
  JOIN public.towns t ON t.id = s.town_id
  WHERE s.id = p_shop_id
    AND s.town_id = p_town_id
    AND s.deleted_at IS NULL
  FOR SHARE OF s;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shop not found in selected town' USING ERRCODE = 'P0002';
  END IF;

  IF NOT v_shop.is_open THEN
    RAISE EXCEPTION 'Shop "%" is currently closed and not accepting orders', v_shop.name
      USING ERRCODE = 'P0002';
  END IF;

  IF p_delivery_lat IS NOT NULL AND p_delivery_lng IS NOT NULL THEN
    v_delivery_geog := ST_SetSRID(ST_MakePoint(p_delivery_lng, p_delivery_lat), 4326)::geography;
    IF NOT ST_DWithin(v_shop.location, v_delivery_geog, v_shop.delivery_radius_meters) THEN
      RAISE EXCEPTION 'Your location is outside "%" delivery radius (% km)',
        v_shop.name, ROUND((v_shop.delivery_radius_meters / 1000.0)::numeric, 1)
        USING ERRCODE = 'P0005';
    END IF;
  END IF;

  FOR v_req IN
    SELECT
      (elem->>'listing_id')::uuid AS listing_id,
      SUM((elem->>'qty')::int)::int AS qty
    FROM jsonb_array_elements(p_items) AS elem
    GROUP BY 1
    ORDER BY 1 ASC
  LOOP
    SELECT *
    INTO v_listing
    FROM public.listings l
    WHERE l.id = v_req.listing_id
      AND l.shop_id = p_shop_id
      AND l.town_id = p_town_id
      AND l.deleted_at IS NULL
    FOR UPDATE;

    IF NOT FOUND OR NOT v_listing.is_available THEN
      RAISE EXCEPTION 'Item is unavailable or does not belong to this shop'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_listing.listing_type = 'PRODUCT' THEN
      IF v_listing.stock_qty < v_req.qty THEN
        RAISE EXCEPTION 'Insufficient stock for "%" (available: %, requested: %)',
          v_listing.title, v_listing.stock_qty, v_req.qty
          USING ERRCODE = 'P0001';
      END IF;

      UPDATE public.listings
      SET stock_qty = stock_qty - v_req.qty
      WHERE id = v_listing.id;
    END IF;

    v_line_total := v_listing.price_paise * v_req.qty;
    v_subtotal_paise := v_subtotal_paise + v_line_total;

    v_resolved_items := v_resolved_items || jsonb_build_array(
      jsonb_build_object(
        'listing_id', v_listing.id,
        'listing_type', v_listing.listing_type,
        'title_snapshot', v_listing.title,
        'unit_price_paise', v_listing.price_paise,
        'qty', v_req.qty,
        'line_total_paise', v_line_total
      )
    );
  END LOOP;

  IF v_subtotal_paise < v_shop.min_order_paise THEN
    RAISE EXCEPTION 'Minimum order for "%" is % paise (current subtotal: % paise)',
      v_shop.name, v_shop.min_order_paise, v_subtotal_paise
      USING ERRCODE = 'P0003';
  END IF;

  v_delivery_fee_paise := COALESCE(v_shop.delivery_fee_paise, v_shop.default_delivery_fee_paise, 0);
  IF v_shop.free_delivery_above_paise > 0 AND v_subtotal_paise >= v_shop.free_delivery_above_paise THEN
    v_delivery_fee_paise := 0;
  END IF;

  v_commission_paise := (v_subtotal_paise * COALESCE(v_shop.commission_bps, 0)) / 10000;
  v_total_paise := v_subtotal_paise + v_delivery_fee_paise;

  v_order_number := 'ORL-' || to_char(now(), 'YYMMDD') || '-' ||
    upper(substring(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO public.orders (
    order_number,
    town_id,
    buyer_id,
    shop_id,
    status,
    payment_method,
    payment_status,
    subtotal_paise,
    delivery_fee_paise,
    commission_paise,
    total_paise,
    delivery_address,
    delivery_location,
    buyer_phone,
    service_slot,
    notes,
    idempotency_key
  )
  VALUES (
    v_order_number,
    p_town_id,
    v_buyer_id,
    p_shop_id,
    'PENDING',
    p_payment_method,
    'UNPAID',
    v_subtotal_paise,
    v_delivery_fee_paise,
    v_commission_paise,
    v_total_paise,
    trim(p_delivery_address),
    v_delivery_geog,
    trim(p_buyer_phone),
    NULLIF(trim(COALESCE(p_service_slot, '')), ''),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    p_idempotency_key
  )
  RETURNING id, created_at INTO v_order_id, v_created_at;

  INSERT INTO public.order_items (
    order_id,
    listing_id,
    listing_type,
    title_snapshot,
    unit_price_paise,
    qty,
    line_total_paise
  )
  SELECT
    v_order_id,
    r.listing_id,
    r.listing_type,
    r.title_snapshot,
    r.unit_price_paise,
    r.qty,
    r.line_total_paise
  FROM jsonb_to_recordset(v_resolved_items) AS r(
    listing_id UUID,
    listing_type public.listing_type,
    title_snapshot TEXT,
    unit_price_paise BIGINT,
    qty INT,
    line_total_paise BIGINT
  );

  INSERT INTO public.order_status_history (
    order_id,
    from_status,
    to_status,
    changed_by,
    reason
  )
  VALUES (
    v_order_id,
    NULL,
    'PENDING',
    v_buyer_id,
    'Order placed by customer'
  );

  RETURN jsonb_build_object(
    'id', v_order_id,
    'order_number', v_order_number,
    'town_id', p_town_id,
    'buyer_id', v_buyer_id,
    'shop_id', p_shop_id,
    'status', 'PENDING',
    'payment_method', p_payment_method,
    'payment_status', 'UNPAID',
    'subtotal_paise', v_subtotal_paise,
    'delivery_fee_paise', v_delivery_fee_paise,
    'commission_paise', v_commission_paise,
    'total_paise', v_total_paise,
    'delivery_address', trim(p_delivery_address),
    'buyer_phone', trim(p_buyer_phone),
    'service_slot', NULLIF(trim(COALESCE(p_service_slot, '')), ''),
    'notes', NULLIF(trim(COALESCE(p_notes, '')), ''),
    'created_at', v_created_at,
    'items', v_resolved_items,
    'shop', jsonb_build_object(
      'id', v_shop.id,
      'name', v_shop.name,
      'slug', v_shop.slug,
      'phone_whatsapp', v_shop.phone_whatsapp,
      'upi_id', v_shop.upi_id,
      'address_line', v_shop.address_line
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_order_atomic(UUID, UUID, JSONB, public.payment_method, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, UUID) TO authenticated;
