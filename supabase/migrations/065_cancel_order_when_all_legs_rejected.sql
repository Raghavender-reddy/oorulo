-- When a restaurant rejected (or every leg was cancelled), the order stayed PENDING forever and the
-- customer waited with no answer. Now the order is CANCELLED and any reserved stock goes back.
CREATE OR REPLACE FUNCTION public.transition_fulfillment_leg(p_fulfillment_id uuid, p_to_status text, p_reason text DEFAULT NULL::text)
 RETURNS order_fulfillments
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_leg public.order_fulfillments%ROWTYPE;
  v_is_owner BOOLEAN := false;
  v_is_staff BOOLEAN := false;
  v_is_rider BOOLEAN := false;
  v_valid BOOLEAN := false;
  v_all_delivered BOOLEAN;
  v_any_active BOOLEAN;
  v_res RECORD;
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
  ELSIF v_all_delivered THEN
    -- every leg was rejected or cancelled and nothing was delivered: close the order and return the stock
    UPDATE public.orders SET status = 'CANCELLED', updated_at = now()
     WHERE id = v_leg.order_id AND status NOT IN ('DELIVERED', 'CANCELLED');
    FOR v_res IN SELECT id FROM public.inventory_reservations WHERE order_id = v_leg.order_id AND status = 'ACTIVE' LOOP
      PERFORM public.release_stock_reservation_atomic(v_res.id);
    END LOOP;
  ELSIF v_any_active THEN
    UPDATE public.orders SET status = 'OUT_FOR_DELIVERY', updated_at = now() WHERE id = v_leg.order_id;
  ELSIF p_to_status IN ('PICKING', 'PREPARING', 'PACKED', 'READY_FOR_PICKUP') THEN
    UPDATE public.orders SET status = 'PREPARING', updated_at = now() WHERE id = v_leg.order_id AND status IN ('PENDING', 'CONFIRMED');
  ELSIF p_to_status = 'CONFIRMED' THEN
    UPDATE public.orders SET status = 'CONFIRMED', updated_at = now() WHERE id = v_leg.order_id AND status = 'PENDING';
  END IF;

  RETURN v_leg;
END;
$function$;
