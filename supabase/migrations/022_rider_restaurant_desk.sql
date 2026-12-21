-- REQ-12: rider and restaurant screens. Functions only; no table changes.

-- 1. Restaurant: the kitchen's open food orders (accept, prepare, ready).
CREATE OR REPLACE FUNCTION public.restaurant_tasks(p_shop_id UUID)
RETURNS TABLE (
  fulfillment_id UUID,
  order_id UUID,
  order_number TEXT,
  status TEXT,
  sla_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ,
  items JSONB
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.shops WHERE id = p_shop_id AND owner_id = auth.uid())
     AND NOT public.can_manage_orders() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    f.id,
    o.id,
    o.order_number,
    f.fulfillment_status,
    f.sla_expires_at,
    o.created_at,
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object('title', oi.title_snapshot, 'qty', oi.qty))
      FROM public.order_items oi
      JOIN public.listings l ON l.id = oi.listing_id
      WHERE oi.order_id = o.id AND oi.is_removed = false AND l.shop_id = p_shop_id
    ), '[]'::jsonb)
  FROM public.order_fulfillments f
  JOIN public.orders o ON o.id = f.order_id
  WHERE f.shop_id = p_shop_id
    AND f.leg_type = 'RESTAURANT_FOOD'
    AND f.fulfillment_status IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP')
  ORDER BY o.created_at;
END;
$$;
GRANT EXECUTE ON FUNCTION public.restaurant_tasks(UUID) TO authenticated;

-- 2. Rider: this rider's open deliveries with the customer's name, phone and map point.
CREATE OR REPLACE FUNCTION public.rider_tasks()
RETURNS TABLE (
  run_id UUID,
  run_number TEXT,
  run_status TEXT,
  fulfillment_id UUID,
  fulfillment_status TEXT,
  order_id UUID,
  order_number TEXT,
  delivery_address TEXT,
  customer_name TEXT,
  customer_phone TEXT,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  total_paise BIGINT,
  payment_method TEXT,
  payment_status TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    r.id,
    r.run_number,
    r.status,
    f.id,
    f.fulfillment_status,
    o.id,
    o.order_number,
    o.delivery_address,
    COALESCE(NULLIF(trim(o.receiver_name), ''), p.full_name),
    COALESCE(NULLIF(trim(o.receiver_phone), ''), o.buyer_phone),
    CASE WHEN o.delivery_location IS NULL THEN NULL ELSE ST_Y(o.delivery_location::geometry) END,
    CASE WHEN o.delivery_location IS NULL THEN NULL ELSE ST_X(o.delivery_location::geometry) END,
    o.total_paise,
    o.payment_method::text,
    o.payment_status::text
  FROM public.delivery_partners dp
  JOIN public.delivery_runs r ON r.delivery_partner_id = dp.id
  JOIN public.delivery_run_fulfillments drf ON drf.run_id = r.id AND drf.is_active
  JOIN public.order_fulfillments f ON f.id = drf.fulfillment_id
  JOIN public.orders o ON o.id = f.order_id
  LEFT JOIN public.profiles p ON p.id = o.buyer_id
  WHERE dp.user_id = auth.uid()
    AND r.status IN ('ASSIGNED', 'ACCEPTED', 'PICKED_UP', 'IN_TRANSIT')
    AND f.fulfillment_status NOT IN ('DELIVERED', 'CANCELLED', 'REJECTED', 'FAILED')
  ORDER BY r.created_at, o.created_at;
$$;
GRANT EXECUTE ON FUNCTION public.rider_tasks() TO authenticated;

-- 3. Rider picked the order up at the hub.
CREATE OR REPLACE FUNCTION public.rider_picked_up(p_run_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.delivery_runs r
    JOIN public.delivery_partners dp ON dp.id = r.delivery_partner_id
    WHERE r.id = p_run_id AND dp.user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Not your run' USING ERRCODE = '42501';
  END IF;

  UPDATE public.delivery_stops
  SET status = 'COMPLETED', completed_at = now()
  WHERE run_id = p_run_id AND stop_type = 'PICKUP' AND status <> 'COMPLETED';

  UPDATE public.delivery_runs
  SET status = 'IN_TRANSIT', started_at = COALESCE(started_at, now()), updated_at = now()
  WHERE id = p_run_id AND status IN ('ASSIGNED', 'ACCEPTED', 'PICKED_UP');
  RETURN true;
END;
$$;
GRANT EXECUTE ON FUNCTION public.rider_picked_up(UUID) TO authenticated;

-- 4. Rider took the money (cash or UPI) at the door: record it, deliver, close the run.
CREATE OR REPLACE FUNCTION public.rider_confirm_payment(
  p_order_id UUID,
  p_method TEXT,
  p_amount_paise BIGINT,
  p_note TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_leg RECORD;
  v_run_id UUID;
  v_first BOOLEAN := true;
BEGIN
  IF p_method NOT IN ('COD_CASH', 'UPI_DOOR') THEN
    RAISE EXCEPTION 'Choose cash or UPI' USING ERRCODE = 'P0002';
  END IF;
  IF COALESCE(p_amount_paise, 0) <= 0 THEN
    RAISE EXCEPTION 'Enter the amount you collected' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;

  FOR v_leg IN
    SELECT f.id AS fid, drf.run_id AS rid
    FROM public.order_fulfillments f
    JOIN public.delivery_run_fulfillments drf ON drf.fulfillment_id = f.id AND drf.is_active
    JOIN public.delivery_runs r ON r.id = drf.run_id
    JOIN public.delivery_partners dp ON dp.id = r.delivery_partner_id
    WHERE f.order_id = p_order_id
      AND dp.user_id = auth.uid()
      AND f.fulfillment_status = 'OUT_FOR_DELIVERY'
  LOOP
    v_run_id := v_leg.rid;
    -- The money is recorded once, on the first leg; later legs close with no extra cash.
    PERFORM public.confirm_delivery_collection(
      v_leg.fid, p_method, CASE WHEN v_first THEN p_amount_paise ELSE 0 END, p_note);
    v_first := false;
  END LOOP;

  IF v_run_id IS NULL THEN
    RAISE EXCEPTION 'This order is not on your run' USING ERRCODE = '42501';
  END IF;

  IF p_amount_paise <> v_order.total_paise THEN
    PERFORM public.raise_ops_alert(
      'PAYMENT_MISMATCH', 'MEDIUM', 'Collected amount differs',
      'Order ' || v_order.order_number || ': collected ' || p_amount_paise || ' paise, expected '
        || v_order.total_paise || ' paise.',
      p_order_id, NULL, NULL, v_order.town_id, '{}'::jsonb);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.delivery_run_fulfillments drf
    JOIN public.order_fulfillments f ON f.id = drf.fulfillment_id
    WHERE drf.run_id = v_run_id AND drf.is_active
      AND f.fulfillment_status NOT IN ('DELIVERED', 'CANCELLED', 'REJECTED', 'FAILED')
  ) THEN
    UPDATE public.delivery_stops SET status = 'COMPLETED', completed_at = COALESCE(completed_at, now())
    WHERE run_id = v_run_id AND status <> 'SKIPPED';
    UPDATE public.delivery_runs
    SET status = 'COMPLETED', completed_at = now(), updated_at = now()
    WHERE id = v_run_id;
  END IF;

  RETURN true;
END;
$$;
GRANT EXECUTE ON FUNCTION public.rider_confirm_payment(UUID, TEXT, BIGINT, TEXT) TO authenticated;

-- 5. Customer could not be reached or refused: fail the run, alert the admin.
CREATE OR REPLACE FUNCTION public.rider_report_no_show(p_order_id UUID, p_reason TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_leg RECORD;
  v_run_id UUID;
BEGIN
  IF length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'Tell us what happened' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;

  FOR v_leg IN
    SELECT f.id AS fid, drf.run_id AS rid
    FROM public.order_fulfillments f
    JOIN public.delivery_run_fulfillments drf ON drf.fulfillment_id = f.id AND drf.is_active
    JOIN public.delivery_runs r ON r.id = drf.run_id
    JOIN public.delivery_partners dp ON dp.id = r.delivery_partner_id
    WHERE f.order_id = p_order_id
      AND dp.user_id = auth.uid()
      AND f.fulfillment_status = 'OUT_FOR_DELIVERY'
  LOOP
    v_run_id := v_leg.rid;
    PERFORM public.transition_fulfillment_leg(v_leg.fid, 'FAILED', p_reason);
  END LOOP;

  IF v_run_id IS NULL THEN
    RAISE EXCEPTION 'This order is not on your run' USING ERRCODE = '42501';
  END IF;

  UPDATE public.delivery_runs
  SET status = 'FAILED', failure_reason = trim(p_reason), updated_at = now()
  WHERE id = v_run_id;

  PERFORM public.raise_ops_alert(
    'DELIVERY_FAILED', 'HIGH', 'Customer not reached',
    'Order ' || v_order.order_number || ': ' || trim(p_reason),
    p_order_id, NULL, NULL, v_order.town_id, jsonb_build_object('run_id', v_run_id));

  PERFORM public.enqueue_notification(
    v_order.buyer_id, 'We could not deliver',
    'Your rider could not reach you for order ' || v_order.order_number || '. Please call us.',
    'ORDER_UPDATE', p_order_id::text);

  RETURN true;
END;
$$;
GRANT EXECUTE ON FUNCTION public.rider_report_no_show(UUID, TEXT) TO authenticated;
