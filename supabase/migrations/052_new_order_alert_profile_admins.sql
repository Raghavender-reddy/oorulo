-- New-order alerts also reach people whose profile role is an admin role,
-- even when their user_roles rows are inactive (the app shows pages by profiles.role).
CREATE OR REPLACE FUNCTION public.trg_notify_staff_new_order()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT ur.user_id
    FROM public.user_roles ur
    JOIN public.roles ro ON ro.id = ur.role_id
    WHERE ur.is_active = true
      AND ro.code IN ('SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER')
    UNION
    SELECT p.id
    FROM public.profiles p
    WHERE p.role::text IN ('SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER')
  LOOP
    PERFORM public.enqueue_notification(
      r.user_id, 'New order received',
      'Order ' || COALESCE(NEW.order_number, '') || ' is waiting for you.',
      'ORDER', NEW.id::text
    );
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;
