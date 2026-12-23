-- Stock reserved for an order was never given back when the order was cancelled, and never
-- deducted when it was delivered. Test orders therefore locked all stock and every new order
-- failed with "Insufficient available stock" even though the shelf was full.
--
-- Now: CANCELLED  -> reservation released (stock available again)
--      DELIVERED  -> reservation consumed (physical stock reduced)
-- A one-time cleanup fixes reservations that are already stuck.

CREATE OR REPLACE FUNCTION public.settle_order_stock()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r RECORD;
BEGIN
  IF NEW.status::text = OLD.status::text THEN
    RETURN NEW;
  END IF;
  IF NEW.status::text = 'CANCELLED' THEN
    FOR r IN SELECT id FROM public.inventory_reservations WHERE order_id = NEW.id AND status = 'ACTIVE' LOOP
      PERFORM public.release_stock_reservation_atomic(r.id);
    END LOOP;
  ELSIF NEW.status::text = 'DELIVERED' THEN
    FOR r IN SELECT id FROM public.inventory_reservations WHERE order_id = NEW.id AND status = 'ACTIVE' LOOP
      PERFORM public.consume_reserved_stock_atomic(r.id);
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_settle_order_stock ON public.orders;
CREATE TRIGGER trg_settle_order_stock
AFTER UPDATE OF status ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.settle_order_stock();

-- Cleanup of reservations that are already stuck.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT res.id, o.status::text AS order_status
      FROM public.inventory_reservations res
      JOIN public.orders o ON o.id = res.order_id
     WHERE res.status = 'ACTIVE' AND o.status::text IN ('CANCELLED', 'DELIVERED')
  LOOP
    IF r.order_status = 'CANCELLED' THEN
      PERFORM public.release_stock_reservation_atomic(r.id);
    ELSE
      PERFORM public.consume_reserved_stock_atomic(r.id);
    END IF;
  END LOOP;
END $$;
