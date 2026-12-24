-- The "Pick a rider" list showed people who no longer hold the rider role.
-- Match the Riders screen: only active riders with an active rider role, listed once.
CREATE OR REPLACE FUNCTION public.admin_list_riders()
RETURNS TABLE (id UUID, name TEXT, phone TEXT, is_available BOOLEAN, open_runs BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_manage_orders() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT dp.id, p.full_name, p.phone, dp.is_available,
    (SELECT COUNT(*) FROM public.delivery_runs r
      WHERE r.delivery_partner_id = dp.id
        AND r.status NOT IN ('COMPLETED', 'CANCELLED', 'FAILED'))
  FROM public.delivery_partners dp
  JOIN public.profiles p ON p.id = dp.user_id
  WHERE dp.is_active = true
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.roles r2 ON r2.id = ur.role_id AND r2.code = 'DELIVERY_PARTNER'
      WHERE ur.user_id = dp.user_id AND ur.is_active = true)
  ORDER BY dp.is_available DESC, p.full_name;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_list_riders() TO authenticated;
NOTIFY pgrst, 'reload schema';
