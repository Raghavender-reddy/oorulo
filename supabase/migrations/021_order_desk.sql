-- REQ-11: the admin order desk. Only functions; no existing table is changed.

-- Who may work orders: the same people who can open the admin screen.
CREATE OR REPLACE FUNCTION public.can_manage_orders()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_super_admin()
    OR EXISTS (SELECT 1 FROM public.town_admins WHERE user_id = auth.uid())
    OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','OPERATIONS_MANAGER','WAREHOUSE_MANAGER','DELIVERY_SUPERVISOR']);
$$;
GRANT EXECUTE ON FUNCTION public.can_manage_orders() TO authenticated;

-- Today's counts for the desk home.
CREATE OR REPLACE FUNCTION public.admin_order_counts()
RETURNS TABLE (new_orders BIGINT, packing BIGINT, out_for_delivery BIGINT, open_alerts BIGINT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.can_manage_orders() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT
    (SELECT COUNT(*) FROM public.orders WHERE status = 'PENDING'),
    (SELECT COUNT(*) FROM public.orders WHERE status IN ('CONFIRMED', 'PREPARING')),
    (SELECT COUNT(*) FROM public.orders WHERE status = 'OUT_FOR_DELIVERY'),
    (SELECT COUNT(*) FROM public.ops_alerts WHERE status = 'OPEN');
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_order_counts() TO authenticated;

-- Riders to pick from: name, phone, free or busy, and how many runs they hold.
CREATE OR REPLACE FUNCTION public.admin_list_riders()
RETURNS TABLE (id UUID, name TEXT, phone TEXT, is_available BOOLEAN, open_runs BIGINT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.can_manage_orders() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT
    dp.id,
    p.full_name,
    p.phone,
    dp.is_available,
    (SELECT COUNT(*) FROM public.delivery_runs r
      WHERE r.delivery_partner_id = dp.id
        AND r.status NOT IN ('COMPLETED', 'CANCELLED', 'FAILED'))
  FROM public.delivery_partners dp
  JOIN public.profiles p ON p.id = dp.user_id
  WHERE dp.is_active = true
  ORDER BY dp.is_available DESC, p.full_name;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_list_riders() TO authenticated;

-- Hand an order's grocery delivery to a rider by hand.
CREATE OR REPLACE FUNCTION public.admin_assign_rider(p_order_id UUID, p_partner_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_partner public.delivery_partners%ROWTYPE;
  v_run_id UUID;
  v_fid UUID;
  v_seq INT := 1;
BEGIN
  IF NOT public.can_manage_orders() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;
  IF v_order.status IN ('DELIVERED', 'CANCELLED', 'PENDING') THEN
    RAISE EXCEPTION 'This order is not ready for a rider' USING ERRCODE = 'P0013';
  END IF;

  SELECT * INTO v_partner FROM public.delivery_partners WHERE id = p_partner_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rider not found' USING ERRCODE = 'P0004';
  END IF;

  INSERT INTO public.delivery_runs (delivery_partner_id, town_id, run_mode, status)
  VALUES (p_partner_id, v_order.town_id, 'SEPARATE', 'ASSIGNED')
  RETURNING id INTO v_run_id;

  INSERT INTO public.delivery_stops (run_id, stop_sequence, stop_type, label, address)
  VALUES (v_run_id, v_seq, 'PICKUP', 'Mana Oori Hub', 'Hub');
  v_seq := v_seq + 1;

  FOR v_fid IN
    SELECT f.id FROM public.order_fulfillments f
    WHERE f.order_id = p_order_id
      AND f.leg_type = 'GROCERY_WAREHOUSE'
      AND f.fulfillment_status IN ('PENDING', 'CONFIRMED', 'PICKING', 'PACKED', 'READY_FOR_PICKUP')
      AND NOT EXISTS (
        SELECT 1 FROM public.delivery_run_fulfillments d WHERE d.fulfillment_id = f.id AND d.is_active
      )
  LOOP
    INSERT INTO public.delivery_run_fulfillments (run_id, fulfillment_id, is_active)
    VALUES (v_run_id, v_fid, true);

    INSERT INTO public.delivery_stops (run_id, fulfillment_id, stop_sequence, stop_type, label, address)
    VALUES (v_run_id, v_fid, v_seq, 'DROP', v_order.order_number, v_order.delivery_address);
    v_seq := v_seq + 1;

    UPDATE public.order_fulfillments
    SET fulfillment_status = 'OUT_FOR_DELIVERY', updated_at = now()
    WHERE id = v_fid;
  END LOOP;

  IF v_seq = 2 THEN
    -- Nothing to carry: undo the empty run.
    DELETE FROM public.delivery_runs WHERE id = v_run_id;
    RAISE EXCEPTION 'No grocery delivery is waiting for a rider on this order' USING ERRCODE = 'P0004';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (auth.uid(), 'RIDER_ASSIGNED_MANUAL', 'order', p_order_id::text,
          jsonb_build_object('partner_id', p_partner_id, 'run_id', v_run_id));

  PERFORM public.enqueue_notification(
    v_partner.user_id, 'New delivery assigned',
    'Order ' || v_order.order_number || ' is ready for you.', 'DELIVERY_UPDATE', v_run_id::text);

  RETURN v_run_id;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_assign_rider(UUID, UUID) TO authenticated;

-- An item is not in stock: remove it, fix the total, tell the customer, and prepare a
-- refund line when the order was already paid.
CREATE OR REPLACE FUNCTION public.mark_item_missing(p_order_id UUID, p_item_id UUID, p_note TEXT DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_item public.order_items%ROWTYPE;
BEGIN
  IF NOT public.can_manage_orders() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;
  IF v_order.status IN ('DELIVERED', 'CANCELLED') THEN
    RAISE EXCEPTION 'This order is already closed' USING ERRCODE = 'P0013';
  END IF;

  UPDATE public.order_items
  SET is_removed = true
  WHERE id = p_item_id AND order_id = p_order_id AND is_removed = false
  RETURNING * INTO v_item;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  PERFORM public.recalculate_order_totals(p_order_id);

  IF v_order.payment_status = 'PAID' AND v_item.line_total_paise > 0 THEN
    INSERT INTO public.refunds (order_id, requested_by, amount_paise, reason)
    VALUES (p_order_id, auth.uid(), v_item.line_total_paise,
            'Item not available: ' || v_item.title_snapshot);
  END IF;

  PERFORM public.enqueue_notification(
    v_order.buyer_id, 'An item is not available',
    v_item.title_snapshot || ' could not be packed and was removed from order ' || v_order.order_number
      || '. Your total is updated.' || COALESCE(' ' || NULLIF(trim(p_note), ''), ''),
    'ORDER_UPDATE', p_order_id::text);

  RETURN true;
END;
$$;
GRANT EXECUTE ON FUNCTION public.mark_item_missing(UUID, UUID, TEXT) TO authenticated;
