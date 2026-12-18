-- ============================================================================
-- 015_order_for_someone_else.sql
-- Let a customer who is outside the delivery area (GPS elsewhere) order for a
-- house inside it. The drop point must still be inside the hub radius; the
-- device GPS check only applies when the customer orders for themselves.
-- Additive: new nullable columns, old rows stay valid (receiver empty = customer).
-- Rollback: re-run the create_order_v3 definition from 014_map_hub_phase_a.sql
--           (after DROP FUNCTION of the 16-argument version below) and drop the
--           three added columns.
-- ============================================================================

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS receiver_name TEXT,
  ADD COLUMN IF NOT EXISTS receiver_phone TEXT,
  ADD COLUMN IF NOT EXISTS ordering_for_other BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.buyer_addresses
  ADD COLUMN IF NOT EXISTS receiver_name TEXT,
  ADD COLUMN IF NOT EXISTS receiver_phone TEXT;

DROP FUNCTION IF EXISTS public.create_order_v3(
  UUID, public.payment_method, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION,
  DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, JSONB, TEXT, TEXT, UUID, TEXT
);

CREATE FUNCTION public.create_order_v3(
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
  p_receiver_phone TEXT DEFAULT NULL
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
  v_device_ok BOOLEAN := false;
  v_for_other BOOLEAN := false;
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

  -- Ordering for yourself: the device must be a trustworthy fix inside the hub area (SEC-05).
  -- Ordering for someone else (for example parents in the town while you are in another
  -- city): the device may be anywhere, but the receiver must be named and the drop point
  -- (checked below) must be inside the hub area.
  IF p_device_lat IS NOT NULL AND p_device_lng IS NOT NULL
     AND p_device_lat BETWEEN -90 AND 90
     AND p_device_lng BETWEEN -180 AND 180
     AND p_device_accuracy_m IS NOT NULL AND p_device_accuracy_m <= 100 THEN
    v_point := ST_SetSRID(ST_MakePoint(p_device_lng, p_device_lat), 4326)::geography;
    v_device_ok :=
      (v_hub.service_zone IS NULL OR ST_Contains(v_hub.service_zone::geometry, v_point::geometry))
      AND ST_DWithin(v_hub.location, v_point, v_hub.delivery_radius_meters);
  END IF;

  IF NOT v_device_ok THEN
    IF COALESCE(btrim(p_receiver_name), '') = '' OR COALESCE(btrim(p_receiver_phone), '') = '' THEN
      RAISE EXCEPTION 'Add the receiver name and phone to order for someone else'
        USING ERRCODE = 'P0021';
    END IF;
    v_for_other := true;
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
      receiver_name = NULLIF(btrim(p_receiver_name), ''),
      receiver_phone = NULLIF(btrim(p_receiver_phone), ''),
      ordering_for_other = v_for_other,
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

REVOKE ALL ON FUNCTION public.create_order_v3(
  UUID, public.payment_method, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION,
  DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, JSONB, TEXT, TEXT, UUID, TEXT, TEXT, TEXT
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.create_order_v3(
  UUID, public.payment_method, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION,
  DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, JSONB, TEXT, TEXT, UUID, TEXT, TEXT, TEXT
) TO authenticated;
