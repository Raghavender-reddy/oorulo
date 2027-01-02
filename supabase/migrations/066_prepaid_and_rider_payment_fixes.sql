-- 062 made a rider unable to deliver an order that was already PAID (manual UPI verified by admin). Already-paid orders now deliver with no cash taken.
CREATE OR REPLACE FUNCTION public.confirm_delivery_collection(
  p_fulfillment_id uuid, p_collected_method text, p_collected_paise bigint, p_notes text DEFAULT NULL::text)
RETURNS order_fulfillments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_leg public.order_fulfillments%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_partner_id UUID;
  v_amount BIGINT := GREATEST(0, COALESCE(p_collected_paise, 0));
  v_method TEXT := p_collected_method;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_collected_method NOT IN ('COD_CASH', 'UPI_DOOR', 'PREPAID') THEN
    RAISE EXCEPTION 'Invalid collection method';
  END IF;

  SELECT * INTO v_leg FROM public.order_fulfillments WHERE id = p_fulfillment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery not found' USING ERRCODE = 'P0004';
  END IF;
  IF v_leg.collected_at IS NOT NULL THEN
    RAISE EXCEPTION 'Payment for this delivery was already recorded' USING ERRCODE = 'P0014';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_leg.order_id;
  IF v_order.payment_status::text = 'PAID' THEN
    -- already paid (manual UPI verified, or an earlier leg collected): deliver without taking money again
    v_method := 'PREPAID';
    v_amount := 0;
  ELSE
    IF p_collected_method = 'PREPAID' THEN
      RAISE EXCEPTION 'This order is not prepaid' USING ERRCODE = 'P0014';
    END IF;
    IF v_amount <> v_order.total_paise THEN
      RAISE EXCEPTION 'Collected amount must match the order total' USING ERRCODE = 'P0014';
    END IF;
  END IF;

  v_leg := public.transition_fulfillment_leg(p_fulfillment_id, 'DELIVERED', p_notes);

  UPDATE public.order_fulfillments
  SET collected_method = v_method,
      collected_paise = v_amount,
      collected_at = now(),
      collected_by = auth.uid()
  WHERE id = p_fulfillment_id
  RETURNING * INTO v_leg;

  -- a prepaid delivery takes no money, so there is nothing to record (the table does not allow a PREPAID method)
  IF v_method <> 'PREPAID' THEN
  INSERT INTO public.payment_transactions (
    order_id, fulfillment_id, method, amount_paise, status, collected_by, reference_note
  ) VALUES (
    v_leg.order_id, p_fulfillment_id, v_method, v_amount, 'COMPLETED', auth.uid(), p_notes
  );
  END IF;

  UPDATE public.orders
  SET payment_status = 'PAID', updated_at = now()
  WHERE id = v_leg.order_id AND payment_status IN ('UNPAID', 'PENDING_VERIFICATION');

  IF v_method = 'COD_CASH' AND v_amount > 0 THEN
    SELECT id INTO v_partner_id FROM public.delivery_partners WHERE user_id = auth.uid() LIMIT 1;
    IF v_partner_id IS NOT NULL THEN
      INSERT INTO public.rider_cash_settlements (delivery_partner_id, expected_cash_paise)
      VALUES (v_partner_id, v_amount)
      ON CONFLICT (delivery_partner_id, settlement_date) DO UPDATE
      SET expected_cash_paise = public.rider_cash_settlements.expected_cash_paise + EXCLUDED.expected_cash_paise;
    END IF;
  END IF;

  RETURN v_leg;
END;
$function$;

CREATE OR REPLACE FUNCTION public.rider_confirm_payment(p_order_id uuid, p_method text, p_amount_paise bigint, p_note text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_leg RECORD;
  v_run_id UUID;
  v_first BOOLEAN := true;
  v_paid BOOLEAN;
BEGIN
  IF p_method NOT IN ('COD_CASH', 'UPI_DOOR') THEN
    RAISE EXCEPTION 'Choose cash or UPI' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;
  v_paid := v_order.payment_status::text = 'PAID';
  IF NOT v_paid AND COALESCE(p_amount_paise, 0) <= 0 THEN
    RAISE EXCEPTION 'Enter the amount you collected' USING ERRCODE = 'P0002';
  END IF;

  FOR v_leg IN
    SELECT f.id AS fid, drf.run_id AS rid
      FROM public.order_fulfillments f
      JOIN public.delivery_run_fulfillments drf ON drf.fulfillment_id = f.id AND drf.is_active
      JOIN public.delivery_runs r ON r.id = drf.run_id
      JOIN public.delivery_partners dp ON dp.id = r.delivery_partner_id
     WHERE f.order_id = p_order_id AND dp.user_id = auth.uid() AND f.fulfillment_status = 'OUT_FOR_DELIVERY'
  LOOP
    v_run_id := v_leg.rid;
    -- The money is recorded once, on the first leg; later legs (and already paid orders) close with no extra cash.
    PERFORM public.confirm_delivery_collection(
      v_leg.fid, p_method, CASE WHEN v_first AND NOT v_paid THEN p_amount_paise ELSE 0 END, p_note);
    v_first := false;
  END LOOP;

  IF v_run_id IS NULL THEN
    RAISE EXCEPTION 'This order is not on your run' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.delivery_run_fulfillments drf
      JOIN public.order_fulfillments f ON f.id = drf.fulfillment_id
     WHERE drf.run_id = v_run_id AND drf.is_active
       AND f.fulfillment_status NOT IN ('DELIVERED', 'CANCELLED', 'REJECTED', 'FAILED')
  ) THEN
    UPDATE public.delivery_stops SET status = 'COMPLETED', completed_at = COALESCE(completed_at, now())
     WHERE run_id = v_run_id AND status <> 'SKIPPED';
    UPDATE public.delivery_runs SET status = 'COMPLETED', completed_at = now(), updated_at = now() WHERE id = v_run_id;
  END IF;
  RETURN true;
END;
$function$;
