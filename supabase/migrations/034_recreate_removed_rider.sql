-- Re-adding a rider whose phone already has a staff login (for example after Remove) now
-- reactivates that same login with the new password instead of failing with USER_EXISTS.
-- Phones that belong to a normal customer account are still refused.

CREATE OR REPLACE FUNCTION public.admin_create_rider(
  p_phone TEXT, p_name TEXT, p_password TEXT,
  p_vehicle_type TEXT DEFAULT 'BIKE', p_vehicle_number TEXT DEFAULT NULL, p_town_id UUID DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions AS $$
DECLARE
  v_digits TEXT := right(regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g'), 10);
  v_user UUID;
  v_partner UUID;
BEGIN
  IF NOT public.can_manage_rules() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF p_vehicle_type NOT IN ('BIKE', 'SCOOTER', 'EV_VAN', 'CYCLE') THEN
    RAISE EXCEPTION 'Pick a vehicle type' USING ERRCODE = 'P0051';
  END IF;

  SELECT id INTO v_user FROM auth.users WHERE lower(email) = v_digits || '@staff.manaoori.app';

  IF v_user IS NOT NULL THEN
    IF p_password IS NULL OR length(p_password) < 6 THEN
      RAISE EXCEPTION 'Password must be at least 6 characters' USING ERRCODE = 'P0062';
    END IF;
    IF EXISTS (SELECT 1 FROM public.delivery_partners dp
                 JOIN public.user_roles ur ON ur.user_id = dp.user_id AND ur.is_active
                 JOIN public.roles r ON r.id = ur.role_id AND r.code = 'DELIVERY_PARTNER'
                WHERE dp.user_id = v_user) THEN
      RAISE EXCEPTION 'USER_EXISTS: this phone number is already an active rider' USING ERRCODE = 'P0063';
    END IF;
    UPDATE auth.users
       SET encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now()
     WHERE id = v_user;
    IF p_name IS NOT NULL AND length(trim(p_name)) >= 2 THEN
      UPDATE public.profiles SET full_name = trim(p_name) WHERE id = v_user;
    END IF;
    v_partner := public.make_rider(v_user, p_vehicle_type, p_vehicle_number, p_town_id);
    UPDATE public.delivery_partners
       SET vehicle_type = p_vehicle_type,
           vehicle_number = NULLIF(trim(COALESCE(p_vehicle_number, '')), '')
     WHERE id = v_partner;
    PERFORM public.admin_set_rider_blocked(v_partner, false, NULL);
  ELSE
    v_user := public.create_phone_user(p_phone, p_name, p_password);
    v_partner := public.make_rider(v_user, p_vehicle_type, p_vehicle_number, p_town_id);
  END IF;

  PERFORM public.log_audit_event('CREATE_RIDER', 'delivery_partner', v_partner::text, p_town_id, '{}'::jsonb);
  RETURN v_partner;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_create_rider(TEXT, TEXT, TEXT, TEXT, TEXT, UUID) TO authenticated;
