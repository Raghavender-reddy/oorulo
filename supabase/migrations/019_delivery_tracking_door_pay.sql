-- REQ-10: delivery tracking, payment at the door, and delivery issues.
-- All functions are SECURITY DEFINER and only touch the caller's own order.

-- 1. Tracking settings live in platform_settings, not in code.
INSERT INTO public.platform_settings (key, value, description) VALUES
  ('rider_ping_interval_seconds', '10'::jsonb, 'How often the rider app sends its location while on a delivery'),
  ('rider_lost_after_seconds', '90'::jsonb, 'After this long with no rider location the customer sees a signal-lost message')
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.get_tracking_settings()
RETURNS TABLE (ping_interval_seconds INT, lost_after_seconds INT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    COALESCE((SELECT (value)::int FROM public.platform_settings WHERE key = 'rider_ping_interval_seconds'), 10),
    COALESCE((SELECT (value)::int FROM public.platform_settings WHERE key = 'rider_lost_after_seconds'), 90);
$$;
GRANT EXECUTE ON FUNCTION public.get_tracking_settings() TO authenticated;

-- 2. The rider of the caller's own order (name, phone, vehicle, last known place).
CREATE OR REPLACE FUNCTION public.get_order_rider(p_order_id UUID)
RETURNS TABLE (
  rider_name TEXT,
  rider_phone TEXT,
  vehicle_type TEXT,
  vehicle_number TEXT,
  last_lat DOUBLE PRECISION,
  last_lng DOUBLE PRECISION,
  last_seen_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.full_name,
    p.phone,
    dp.vehicle_type,
    dp.vehicle_number,
    (SELECT u.lat FROM public.delivery_location_updates u WHERE u.run_id = drf.run_id ORDER BY u.recorded_at DESC LIMIT 1),
    (SELECT u.lng FROM public.delivery_location_updates u WHERE u.run_id = drf.run_id ORDER BY u.recorded_at DESC LIMIT 1),
    (SELECT u.recorded_at FROM public.delivery_location_updates u WHERE u.run_id = drf.run_id ORDER BY u.recorded_at DESC LIMIT 1)
  FROM public.orders o
  JOIN public.order_fulfillments f ON f.order_id = o.id
  JOIN public.delivery_run_fulfillments drf ON drf.fulfillment_id = f.id AND drf.is_active
  JOIN public.delivery_runs r ON r.id = drf.run_id
  JOIN public.delivery_partners dp ON dp.id = r.delivery_partner_id
  JOIN public.profiles p ON p.id = dp.user_id
  WHERE o.id = p_order_id AND o.buyer_id = auth.uid()
  ORDER BY drf.run_id
  LIMIT 1;
$$;
GRANT EXECUTE ON FUNCTION public.get_order_rider(UUID) TO authenticated;

-- 3. UPI at the door did not work: switch to cash. Recorded as a new event; the
--    earlier UPI attempt is kept as a failed transaction, never edited.
CREATE OR REPLACE FUNCTION public.switch_order_payment_to_cash(p_order_id UUID)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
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
    INSERT INTO public.payment_transactions (order_id, method, amount_paise, status, collected_by, reference_note)
    VALUES (p_order_id, 'UPI_DOOR', v_order.total_paise, 'FAILED', auth.uid(), 'Customer switched to cash at the door');

    UPDATE public.orders
    SET payment_method = 'COD', payment_status = 'UNPAID', updated_at = now()
    WHERE id = p_order_id
    RETURNING * INTO v_order;
  END IF;

  RETURN v_order;
END;
$$;
GRANT EXECUTE ON FUNCTION public.switch_order_payment_to_cash(UUID) TO authenticated;

-- 4. Missing or wrong item after delivery: one ticket the admin can act on.
CREATE OR REPLACE FUNCTION public.report_order_issue(
  p_order_id UUID,
  p_kind TEXT,
  p_note TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_ticket public.support_tickets%ROWTYPE;
BEGIN
  IF p_kind NOT IN ('MISSING_ITEM', 'WRONG_ITEM', 'DAMAGED_ITEM', 'OTHER') THEN
    RAISE EXCEPTION 'Unknown issue type' USING ERRCODE = 'P0002';
  END IF;
  IF length(trim(COALESCE(p_note, ''))) < 3 THEN
    RAISE EXCEPTION 'Please tell us what went wrong' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_order FROM public.orders
  WHERE id = p_order_id AND buyer_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;
  IF v_order.status <> 'DELIVERED' THEN
    RAISE EXCEPTION 'You can report an item problem only after delivery' USING ERRCODE = 'P0013';
  END IF;

  INSERT INTO public.support_tickets (user_id, order_id, category, subject, priority)
  VALUES (auth.uid(), p_order_id, p_kind, 'Problem with order ' || v_order.order_number, 'HIGH')
  RETURNING * INTO v_ticket;

  INSERT INTO public.support_messages (ticket_id, sender_id, is_staff, body)
  VALUES (v_ticket.id, auth.uid(), false, trim(p_note));

  RETURN v_ticket.ticket_number;
END;
$$;
GRANT EXECUTE ON FUNCTION public.report_order_issue(UUID, TEXT, TEXT) TO authenticated;
