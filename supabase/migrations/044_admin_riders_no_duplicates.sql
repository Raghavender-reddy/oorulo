-- A rider with more than one active DELIVERY_PARTNER role row was listed twice.
-- Use EXISTS so each rider appears once.
DROP FUNCTION IF EXISTS public.admin_riders();
CREATE OR REPLACE FUNCTION public.admin_riders()
RETURNS TABLE (
  id UUID, name TEXT, phone TEXT, vehicle_type TEXT, vehicle_number TEXT,
  is_active BOOLEAN, is_available BOOLEAN, blocked_reason TEXT, open_runs BIGINT, user_id UUID
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_manage_orders() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT dp.id, p.full_name, p.phone, dp.vehicle_type, dp.vehicle_number, dp.is_active, dp.is_available, dp.blocked_reason,
         (SELECT COUNT(*) FROM public.delivery_runs r
           WHERE r.delivery_partner_id = dp.id AND r.status NOT IN ('COMPLETED', 'CANCELLED', 'FAILED')),
         dp.user_id
  FROM public.delivery_partners dp
  JOIN public.profiles p ON p.id = dp.user_id
  WHERE EXISTS (
    SELECT 1 FROM public.user_roles ur
    JOIN public.roles r2 ON r2.id = ur.role_id AND r2.code = 'DELIVERY_PARTNER'
    WHERE ur.user_id = dp.user_id AND ur.is_active = true
  )
  ORDER BY dp.is_active DESC, p.full_name;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_riders() TO authenticated;
NOTIFY pgrst, 'reload schema';
