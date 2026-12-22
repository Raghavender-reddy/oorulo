-- 038: Atomically release reserved stock on order cancellation & keep order status
-- synced across Customer (/orders), Admin (/admin), and Delivery (/delivery).

-- 0. Ensure release_stock_reservation_atomic exists (self-contained).
CREATE OR REPLACE FUNCTION public.release_stock_reservation_atomic(p_reservation_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res public.inventory_reservations%ROWTYPE;
  v_inv public.inventory%ROWTYPE;
BEGIN
  SELECT * INTO v_res FROM public.inventory_reservations WHERE id = p_reservation_id FOR UPDATE;
  IF NOT FOUND OR v_res.status <> 'ACTIVE' THEN RETURN; END IF;

  SELECT * INTO v_inv
  FROM public.inventory
  WHERE warehouse_id = v_res.warehouse_id AND variant_id = v_res.variant_id
  FOR UPDATE;

  UPDATE public.inventory
  SET reserved_qty = GREATEST(0, reserved_qty - v_res.qty), updated_at = now()
  WHERE id = v_inv.id;

  UPDATE public.inventory_reservations SET status = 'RELEASED' WHERE id = v_res.id;

  INSERT INTO public.stock_movements (
    warehouse_id, variant_id, movement_type, qty_delta, previous_qty, new_qty, reason, reference_id, updated_by
  ) VALUES (
    v_res.warehouse_id, v_res.variant_id, 'RELEASE', v_res.qty, v_inv.available_qty, v_inv.available_qty + v_res.qty,
    'Reservation released', COALESCE(v_res.order_id::text, v_res.id::text), auth.uid()
  );
END;
$$;

-- 1. Trigger: when an order transitions to CANCELLED (via customer cancel,
--    admin reject, or any RPC), release all ACTIVE inventory reservations
--    and cancel any non-terminal fulfillment legs.
CREATE OR REPLACE FUNCTION public.trg_orders_sync_on_cancel()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res_id UUID;
BEGIN
  IF NEW.status = 'CANCELLED' AND OLD.status IS DISTINCT FROM 'CANCELLED' THEN
    FOR v_res_id IN
      SELECT id FROM public.inventory_reservations
      WHERE order_id = NEW.id AND status = 'ACTIVE'
      FOR UPDATE
    LOOP
      PERFORM public.release_stock_reservation_atomic(v_res_id);
    END LOOP;

    UPDATE public.order_fulfillments
    SET fulfillment_status = 'CANCELLED', updated_at = now()
    WHERE order_id = NEW.id
      AND fulfillment_status NOT IN ('DELIVERED', 'CANCELLED', 'REJECTED', 'FAILED');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_sync_on_cancel ON public.orders;
CREATE TRIGGER trg_orders_sync_on_cancel
  AFTER UPDATE OF status ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_orders_sync_on_cancel();

-- 2. Trigger: when a fulfillment leg moves to OUT_FOR_DELIVERY, advance the
--    parent order to OUT_FOR_DELIVERY if it is still in an earlier stage.
CREATE OR REPLACE FUNCTION public.trg_fulfillments_sync_order_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
BEGIN
  IF NEW.fulfillment_status = 'OUT_FOR_DELIVERY'
     AND OLD.fulfillment_status IS DISTINCT FROM 'OUT_FOR_DELIVERY' THEN
    SELECT * INTO v_order FROM public.orders WHERE id = NEW.order_id FOR UPDATE;
    IF FOUND AND v_order.status IN ('PENDING', 'CONFIRMED', 'PREPARING') THEN
      UPDATE public.orders
      SET status = 'OUT_FOR_DELIVERY', updated_at = now()
      WHERE id = NEW.order_id;

      INSERT INTO public.order_status_history (order_id, from_status, to_status, changed_by, reason)
      VALUES (
        NEW.order_id,
        v_order.status,
        'OUT_FOR_DELIVERY',
        auth.uid(),
        'Synced when delivery leg went out for delivery'
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_fulfillments_sync_order_status ON public.order_fulfillments;
CREATE TRIGGER trg_fulfillments_sync_order_status
  AFTER UPDATE OF fulfillment_status ON public.order_fulfillments
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fulfillments_sync_order_status();

-- 3. Ensure rider_picked_up also ensures parent orders are OUT_FOR_DELIVERY.
CREATE OR REPLACE FUNCTION public.rider_picked_up(p_run_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_run public.delivery_runs%ROWTYPE;
  v_partner public.delivery_partners%ROWTYPE;
BEGIN
  SELECT * INTO v_run FROM public.delivery_runs WHERE id = p_run_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Run not found' USING ERRCODE = 'P0004';
  END IF;
  SELECT * INTO v_partner FROM public.delivery_partners WHERE id = v_run.delivery_partner_id;
  IF NOT FOUND OR v_partner.user_id <> auth.uid() THEN
    RAISE EXCEPTION 'Not your run' USING ERRCODE = '42501';
  END IF;

  UPDATE public.delivery_stops
  SET status = 'COMPLETED', completed_at = now()
  WHERE run_id = p_run_id AND stop_type = 'PICKUP' AND status <> 'COMPLETED';

  UPDATE public.delivery_runs
  SET status = 'IN_TRANSIT', started_at = COALESCE(started_at, now()), updated_at = now()
  WHERE id = p_run_id AND status IN ('ASSIGNED', 'ACCEPTED', 'PICKED_UP');

  UPDATE public.order_fulfillments f
  SET fulfillment_status = 'OUT_FOR_DELIVERY', updated_at = now()
  FROM public.delivery_run_fulfillments drf
  WHERE drf.run_id = p_run_id
    AND drf.fulfillment_id = f.id
    AND drf.is_active
    AND f.fulfillment_status IN ('PENDING', 'CONFIRMED', 'PICKING', 'PACKED', 'READY_FOR_PICKUP');

  RETURN true;
END;
$$;
GRANT EXECUTE ON FUNCTION public.rider_picked_up(UUID) TO authenticated;

-- 4. One-time backfill for any stuck reservations on already-cancelled orders
--    and any orders whose fulfillment legs already went OUT_FOR_DELIVERY.
DO $$
DECLARE
  v_res_id UUID;
BEGIN
  FOR v_res_id IN
    SELECT r.id
    FROM public.inventory_reservations r
    JOIN public.orders o ON o.id = r.order_id
    WHERE r.status = 'ACTIVE' AND o.status = 'CANCELLED'
  LOOP
    PERFORM public.release_stock_reservation_atomic(v_res_id);
  END LOOP;

  UPDATE public.order_fulfillments f
  SET fulfillment_status = 'CANCELLED', updated_at = now()
  FROM public.orders o
  WHERE f.order_id = o.id
    AND o.status = 'CANCELLED'
    AND f.fulfillment_status NOT IN ('DELIVERED', 'CANCELLED', 'REJECTED', 'FAILED');

  UPDATE public.orders o
  SET status = 'OUT_FOR_DELIVERY', updated_at = now()
  WHERE o.status IN ('PENDING', 'CONFIRMED', 'PREPARING')
    AND EXISTS (
      SELECT 1 FROM public.order_fulfillments f
      WHERE f.order_id = o.id AND f.fulfillment_status = 'OUT_FOR_DELIVERY'
    );
END $$;

-- 5. Ensure grocery service flag is enabled when a hub shop is open.
UPDATE public.services
SET is_enabled_globally = true
WHERE slug = 'grocery'
  AND is_enabled_globally = false
  AND EXISTS (
    SELECT 1 FROM public.shops WHERE is_hub = true AND is_open = true AND deleted_at IS NULL
  );
