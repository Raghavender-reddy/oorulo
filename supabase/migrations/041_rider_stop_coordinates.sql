-- 041: Store real pickup/drop coordinates & hub address on delivery_stops
-- so delivery partners always see where to pick up and deliver on the map.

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
  v_pickup_label TEXT := 'Mana Oori Hub';
  v_pickup_address TEXT := 'Mana Oori Hub, Makthal, Telangana';
  v_pickup_lat DOUBLE PRECISION;
  v_pickup_lng DOUBLE PRECISION;
  v_drop_lat DOUBLE PRECISION;
  v_drop_lng DOUBLE PRECISION;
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

  -- Prefer the order's shop address/coordinates for pickup; fall back to town center.
  SELECT
    COALESCE(NULLIF(s.name, ''), 'Mana Oori Hub'),
    COALESCE(NULLIF(s.address_line, ''), 'Mana Oori Hub, Makthal, Telangana'),
    CASE WHEN s.location IS NOT NULL THEN ST_Y(s.location::geometry) ELSE NULL END,
    CASE WHEN s.location IS NOT NULL THEN ST_X(s.location::geometry) ELSE NULL END
  INTO v_pickup_label, v_pickup_address, v_pickup_lat, v_pickup_lng
  FROM public.shops s
  WHERE s.id = v_order.shop_id;

  IF v_pickup_lat IS NULL OR v_pickup_lng IS NULL THEN
    SELECT
      CASE WHEN t.center IS NOT NULL THEN ST_Y(t.center::geometry) ELSE NULL END,
      CASE WHEN t.center IS NOT NULL THEN ST_X(t.center::geometry) ELSE NULL END
    INTO v_pickup_lat, v_pickup_lng
    FROM public.towns t
    WHERE t.id = v_order.town_id;
  END IF;

  IF v_order.delivery_location IS NOT NULL THEN
    v_drop_lat := ST_Y(v_order.delivery_location::geometry);
    v_drop_lng := ST_X(v_order.delivery_location::geometry);
  END IF;

  INSERT INTO public.delivery_runs (delivery_partner_id, town_id, run_mode, status)
  VALUES (p_partner_id, v_order.town_id, 'SEPARATE', 'ASSIGNED')
  RETURNING id INTO v_run_id;

  INSERT INTO public.delivery_stops (run_id, stop_sequence, stop_type, label, address, lat, lng)
  VALUES (v_run_id, v_seq, 'PICKUP', v_pickup_label, v_pickup_address, v_pickup_lat, v_pickup_lng);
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

    INSERT INTO public.delivery_stops (run_id, fulfillment_id, stop_sequence, stop_type, label, address, lat, lng)
    VALUES (v_run_id, v_fid, v_seq, 'DROP', v_order.order_number, v_order.delivery_address, v_drop_lat, v_drop_lng);
    v_seq := v_seq + 1;

    UPDATE public.order_fulfillments
    SET fulfillment_status = 'OUT_FOR_DELIVERY', updated_at = now()
    WHERE id = v_fid;
  END LOOP;

  IF v_seq = 2 THEN
    DELETE FROM public.delivery_runs WHERE id = v_run_id;
    RAISE EXCEPTION 'No grocery delivery is waiting for a rider on this order' USING ERRCODE = 'P0004';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (auth.uid(), 'RIDER_ASSIGNED_MANUAL', 'order', p_order_id::text,
          jsonb_build_object('partner_id', p_partner_id, 'run_id', v_run_id));

  PERFORM public.enqueue_notification(
    v_partner.user_id, 'New delivery assigned',
    'Order ' || v_order.order_number || ' is assigned to you.',
    'DELIVERY', jsonb_build_object('order_id', p_order_id, 'run_id', v_run_id)
  );
  PERFORM public.enqueue_notification(
    v_order.buyer_id, 'Out for delivery',
    'Your order ' || v_order.order_number || ' is on the way.',
    'ORDER', jsonb_build_object('order_id', p_order_id)
  );

  RETURN v_run_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_assign_rider(UUID, UUID) TO authenticated;

-- Backfill DROP stop coordinates from orders.delivery_location
UPDATE public.delivery_stops ds
SET
  lat = ST_Y(o.delivery_location::geometry),
  lng = ST_X(o.delivery_location::geometry)
FROM public.order_fulfillments f
JOIN public.orders o ON o.id = f.order_id
WHERE ds.fulfillment_id = f.id
  AND ds.stop_type = 'DROP'
  AND (ds.lat IS NULL OR ds.lng IS NULL)
  AND o.delivery_location IS NOT NULL;

-- Backfill bare 'Hub' PICKUP stops with shop/town address and coordinates
UPDATE public.delivery_stops ds
SET
  address = COALESCE(NULLIF(s.address_line, ''), 'Mana Oori Hub, Makthal, Telangana'),
  lat = COALESCE(
    CASE WHEN s.location IS NOT NULL THEN ST_Y(s.location::geometry) ELSE NULL END,
    CASE WHEN t.center IS NOT NULL THEN ST_Y(t.center::geometry) ELSE NULL END
  ),
  lng = COALESCE(
    CASE WHEN s.location IS NOT NULL THEN ST_X(s.location::geometry) ELSE NULL END,
    CASE WHEN t.center IS NOT NULL THEN ST_X(t.center::geometry) ELSE NULL END
  )
FROM public.delivery_run_fulfillments drf
JOIN public.order_fulfillments f ON f.id = drf.fulfillment_id
JOIN public.orders o ON o.id = f.order_id
LEFT JOIN public.shops s ON s.id = o.shop_id
LEFT JOIN public.towns t ON t.id = o.town_id
WHERE ds.run_id = drf.run_id
  AND ds.stop_type = 'PICKUP'
  AND (ds.address = 'Hub' OR ds.lat IS NULL OR ds.lng IS NULL);

NOTIFY pgrst, 'reload schema';
