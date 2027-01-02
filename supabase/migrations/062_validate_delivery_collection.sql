-- A rider could record any amount (even Rs 1) as collected, mark the order PAID, and record it twice.
-- Collected cash must now match the order total, and a delivery can only be collected once.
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
  IF p_collected_method = 'PREPAID' THEN
    IF v_order.payment_status::text <> 'PAID' THEN
      RAISE EXCEPTION 'This order is not prepaid' USING ERRCODE = 'P0014';
    END IF;
    v_amount := 0;
  ELSE
    IF v_order.payment_status::text = 'PAID' THEN
      RAISE EXCEPTION 'This order is already paid' USING ERRCODE = 'P0014';
    END IF;
    IF v_amount <> v_order.total_paise THEN
      RAISE EXCEPTION 'Collected amount must match the order total' USING ERRCODE = 'P0014';
    END IF;
  END IF;

  v_leg := public.transition_fulfillment_leg(p_fulfillment_id, 'DELIVERED', p_notes);

  UPDATE public.order_fulfillments
  SET collected_method = p_collected_method,
      collected_paise = v_amount,
      collected_at = now(),
      collected_by = auth.uid()
  WHERE id = p_fulfillment_id
  RETURNING * INTO v_leg;

  INSERT INTO public.payment_transactions (
    order_id, fulfillment_id, method, amount_paise, status, collected_by, reference_note
  ) VALUES (
    v_leg.order_id, p_fulfillment_id, p_collected_method, v_amount, 'COMPLETED', auth.uid(), p_notes
  );

  UPDATE public.orders
  SET payment_status = 'PAID', updated_at = now()
  WHERE id = v_leg.order_id AND payment_status IN ('UNPAID', 'PENDING_VERIFICATION');

  IF p_collected_method = 'COD_CASH' AND v_amount > 0 THEN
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
