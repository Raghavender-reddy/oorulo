-- Staff were not alerted when a customer placed an order. Alert admins and operations managers.
CREATE OR REPLACE FUNCTION public.trg_notify_staff_new_order()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT DISTINCT ur.user_id
    FROM public.user_roles ur
    JOIN public.roles ro ON ro.id = ur.role_id
    WHERE ur.is_active = true
      AND ro.code IN ('SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER')
  LOOP
    PERFORM public.enqueue_notification(
      r.user_id, 'New order received',
      'Order ' || COALESCE(NEW.order_number, '') || ' is waiting for you.',
      'ORDER', NEW.id::text
    );
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW; -- an alert problem must never block an order
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_notify_staff ON public.orders;
CREATE TRIGGER trg_orders_notify_staff
  AFTER INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.trg_notify_staff_new_order();
