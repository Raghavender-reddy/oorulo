-- Delivered orders never took stock off the shelf: reservations stayed ACTIVE forever, so
-- reserved_qty kept growing and physical_qty never dropped. Consume the order's active
-- reservations the moment it becomes DELIVERED.
CREATE OR REPLACE FUNCTION public.consume_stock_on_delivery()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE r record;
BEGIN
  IF NEW.status = 'DELIVERED' AND OLD.status IS DISTINCT FROM 'DELIVERED' THEN
    FOR r IN SELECT id FROM public.inventory_reservations WHERE order_id = NEW.id AND status = 'ACTIVE' LOOP
      PERFORM public.consume_reserved_stock_atomic(r.id);
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.consume_stock_on_delivery() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_consume_stock_on_delivery ON public.orders;
CREATE TRIGGER trg_consume_stock_on_delivery
  AFTER UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.consume_stock_on_delivery();
