-- ============================================================================
-- 018: make placing an order safe to repeat (double tap, network drop, retry)
-- ============================================================================
-- orders.idempotency_key and its unique index (buyer_id, key) exist since 005 but nothing sent
-- a key. create_order_v4 is create_order_v3 plus that key:
--   * a repeat call with the same key returns the order that already exists (no second order)
--   * two calls at the same moment are serialised by an advisory lock on (buyer, key)
-- create_order_v3 stays as it is; the app falls back to it until this runs.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_order_v4(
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
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_existing RECORD;
  v_result JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || p_idempotency_key::text, 0));

    SELECT o.id, o.order_number, o.subtotal_paise, o.delivery_fee_paise, o.total_paise
      INTO v_existing
      FROM public.orders o
     WHERE o.buyer_id = v_uid AND o.idempotency_key = p_idempotency_key;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'id', v_existing.id,
        'order_number', v_existing.order_number,
        'subtotal_paise', v_existing.subtotal_paise,
        'delivery_fee_paise', v_existing.delivery_fee_paise,
        'total_paise', v_existing.total_paise,
        'duplicate', true
      );
    END IF;
  END IF;

  v_result := public.create_order_v3(
    p_town_id, p_payment_method, p_device_lat, p_device_lng, p_device_accuracy_m,
    p_drop_lat, p_drop_lng, p_delivery_address, p_buyer_phone, p_items,
    p_notes, p_coupon_code, p_address_id, p_service_slot, p_receiver_name, p_receiver_phone
  );

  IF p_idempotency_key IS NOT NULL THEN
    UPDATE public.orders
       SET idempotency_key = p_idempotency_key
     WHERE id = (v_result->>'id')::uuid;
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.create_order_v4(
  UUID, public.payment_method, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION,
  DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, JSONB, TEXT, TEXT, UUID, TEXT, TEXT, TEXT, UUID
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.create_order_v4(
  UUID, public.payment_method, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION,
  DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, JSONB, TEXT, TEXT, UUID, TEXT, TEXT, TEXT, UUID
) TO authenticated;
