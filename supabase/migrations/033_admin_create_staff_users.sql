-- Admin creates riders and restaurant owners directly: phone number + a password the admin hands over.
-- No invite, no Google sign-in needed. The person signs in with the 10 digit number and that password.
-- Behind the scenes the login email is <10 digits>@staff.manaoori.app (never shown, never mailed).

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.create_phone_user(p_phone TEXT, p_name TEXT, p_password TEXT)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions AS $$
DECLARE
  v_digits TEXT := right(regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g'), 10);
  v_email TEXT;
  v_id UUID := gen_random_uuid();
BEGIN
  IF length(v_digits) <> 10 THEN
    RAISE EXCEPTION 'Enter a valid 10 digit phone number' USING ERRCODE = 'P0060';
  END IF;
  IF p_name IS NULL OR length(trim(p_name)) < 2 THEN
    RAISE EXCEPTION 'Enter the person''s name' USING ERRCODE = 'P0061';
  END IF;
  IF p_password IS NULL OR length(p_password) < 6 THEN
    RAISE EXCEPTION 'Password must be at least 6 characters' USING ERRCODE = 'P0062';
  END IF;
  v_email := v_digits || '@staff.manaoori.app';
  IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_email)
     OR EXISTS (SELECT 1 FROM public.profiles WHERE right(regexp_replace(COALESCE(phone, ''), '\D', '', 'g'), 10) = v_digits) THEN
    RAISE EXCEPTION 'USER_EXISTS: this phone number already has an account' USING ERRCODE = 'P0063';
  END IF;

  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
  ) VALUES (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
    crypt(p_password, gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('full_name', trim(p_name), 'phone', v_digits),
    now(), now(), '', '', '', ''
  );

  INSERT INTO auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  VALUES (gen_random_uuid(), v_id, v_id::text,
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
          'email', now(), now(), now());

  -- handle_new_user creates the profile; make sure name and phone are set either way.
  INSERT INTO public.profiles (id, full_name, phone, role)
  VALUES (v_id, trim(p_name), v_digits, 'BUYER')
  ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, phone = EXCLUDED.phone;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_phone_user(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- Rider: account + rider record + role in one step.
CREATE OR REPLACE FUNCTION public.admin_create_rider(
  p_phone TEXT, p_name TEXT, p_password TEXT,
  p_vehicle_type TEXT DEFAULT 'BIKE', p_vehicle_number TEXT DEFAULT NULL, p_town_id UUID DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions AS $$
DECLARE
  v_user UUID;
  v_partner UUID;
BEGIN
  IF NOT public.can_manage_rules() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF p_vehicle_type NOT IN ('BIKE', 'SCOOTER', 'EV_VAN', 'CYCLE') THEN
    RAISE EXCEPTION 'Pick a vehicle type' USING ERRCODE = 'P0051';
  END IF;
  v_user := public.create_phone_user(p_phone, p_name, p_password);
  v_partner := public.make_rider(v_user, p_vehicle_type, p_vehicle_number, p_town_id);
  PERFORM public.log_audit_event('CREATE_RIDER', 'delivery_partner', v_partner::text, p_town_id, '{}'::jsonb);
  RETURN v_partner;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_create_rider(TEXT, TEXT, TEXT, TEXT, TEXT, UUID) TO authenticated;

-- Restaurant: owner account + the restaurant (already verified, map point at the town centre until edited).
CREATE OR REPLACE FUNCTION public.admin_create_restaurant(
  p_owner_phone TEXT, p_owner_name TEXT, p_password TEXT,
  p_name TEXT, p_address TEXT, p_town_id UUID
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions AS $$
DECLARE
  v_user UUID;
  v_shop UUID;
  v_slug TEXT;
  v_digits TEXT := right(regexp_replace(COALESCE(p_owner_phone, ''), '\D', '', 'g'), 10);
BEGIN
  IF NOT public.can_manage_catalog() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF p_name IS NULL OR length(trim(p_name)) < 2 OR p_address IS NULL OR length(trim(p_address)) < 3 THEN
    RAISE EXCEPTION 'Enter the restaurant name and address' USING ERRCODE = 'P0064';
  END IF;
  v_user := public.create_phone_user(p_owner_phone, p_owner_name, p_password);
  v_slug := regexp_replace(lower(trim(p_name)), '[^a-z0-9]+', '-', 'g') || '-' || substr(v_user::text, 1, 6);
  INSERT INTO public.shops (owner_id, town_id, name, slug, shop_kind, category, phone_whatsapp, address_line,
                            location, is_verified, is_open)
  SELECT v_user, t.id, trim(p_name), v_slug, 'RETAIL', 'Restaurant', v_digits, trim(p_address), t.center, true, true
    FROM public.towns t WHERE t.id = p_town_id
  RETURNING id INTO v_shop;
  IF v_shop IS NULL THEN RAISE EXCEPTION 'Town not found' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.log_audit_event('CREATE_RESTAURANT', 'shop', v_shop::text, p_town_id, '{}'::jsonb);
  RETURN v_shop;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_create_restaurant(TEXT, TEXT, TEXT, TEXT, TEXT, UUID) TO authenticated;

-- Forgot password: admin sets a new one. Super admins and other admins cannot be reset from here.
CREATE OR REPLACE FUNCTION public.admin_reset_password(p_user_id UUID, p_password TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions AS $$
BEGIN
  IF NOT public.can_manage_rules() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF p_password IS NULL OR length(p_password) < 6 THEN
    RAISE EXCEPTION 'Password must be at least 6 characters' USING ERRCODE = 'P0062';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id AND role = 'SUPER_ADMIN')
     OR EXISTS (SELECT 1 FROM public.town_admins WHERE user_id = p_user_id) THEN
    RAISE EXCEPTION 'Admin passwords cannot be reset here' USING ERRCODE = '42501';
  END IF;
  UPDATE auth.users SET encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now() WHERE id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.log_audit_event('RESET_PASSWORD', 'user', p_user_id::text, NULL, '{}'::jsonb);
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_reset_password(UUID, TEXT) TO authenticated;

-- Rider edit and remove.
CREATE OR REPLACE FUNCTION public.admin_update_rider(p_partner_id UUID, p_vehicle_type TEXT, p_vehicle_number TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_manage_rules() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF p_vehicle_type NOT IN ('BIKE', 'SCOOTER', 'EV_VAN', 'CYCLE') THEN
    RAISE EXCEPTION 'Pick a vehicle type' USING ERRCODE = 'P0051';
  END IF;
  UPDATE public.delivery_partners
     SET vehicle_type = p_vehicle_type, vehicle_number = NULLIF(trim(COALESCE(p_vehicle_number, '')), '')
   WHERE id = p_partner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rider not found' USING ERRCODE = 'P0002'; END IF;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_update_rider(UUID, TEXT, TEXT) TO authenticated;

-- Remove = block (open runs get released) and take the rider role away. History stays.
CREATE OR REPLACE FUNCTION public.admin_remove_rider(p_partner_id UUID)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user UUID;
  v_released INT;
BEGIN
  IF NOT public.can_manage_rules() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  SELECT user_id INTO v_user FROM public.delivery_partners WHERE id = p_partner_id;
  IF v_user IS NULL THEN RAISE EXCEPTION 'Rider not found' USING ERRCODE = 'P0002'; END IF;
  v_released := public.admin_set_rider_blocked(p_partner_id, true, 'Removed by admin');
  UPDATE public.user_roles SET is_active = false
   WHERE user_id = v_user AND role_id = (SELECT id FROM public.roles WHERE code = 'DELIVERY_PARTNER');
  RETURN v_released;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_remove_rider(UUID) TO authenticated;

-- Restaurant edit and delete.
CREATE OR REPLACE FUNCTION public.admin_update_restaurant(p_shop UUID, p_name TEXT, p_phone TEXT, p_address TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_manage_catalog() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF p_name IS NULL OR length(trim(p_name)) < 2 OR p_address IS NULL OR length(trim(p_address)) < 3 THEN
    RAISE EXCEPTION 'Enter the restaurant name and address' USING ERRCODE = 'P0064';
  END IF;
  UPDATE public.shops
     SET name = trim(p_name), phone_whatsapp = COALESCE(NULLIF(trim(p_phone), ''), phone_whatsapp),
         address_line = trim(p_address), updated_at = now()
   WHERE id = p_shop AND COALESCE(is_hub, false) = false AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Restaurant not found' USING ERRCODE = 'P0002'; END IF;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_update_restaurant(UUID, TEXT, TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_delete_restaurant(p_shop UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_manage_catalog() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.order_fulfillments f
     WHERE f.shop_id = p_shop AND f.fulfillment_status NOT IN ('DELIVERED', 'CANCELLED', 'REJECTED')
  ) THEN
    RAISE EXCEPTION 'This restaurant has orders in progress. Finish or cancel them first.' USING ERRCODE = 'P0065';
  END IF;
  UPDATE public.shops SET deleted_at = now(), is_open = false, updated_at = now()
   WHERE id = p_shop AND COALESCE(is_hub, false) = false AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Restaurant not found' USING ERRCODE = 'P0002'; END IF;
  UPDATE public.listings SET is_available = false WHERE shop_id = p_shop;
  PERFORM public.log_audit_event('DELETE_RESTAURANT', 'shop', p_shop::text, NULL, '{}'::jsonb);
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_delete_restaurant(UUID) TO authenticated;

-- admin_restaurants should hide deleted restaurants and expose the owner for password reset.
DROP FUNCTION IF EXISTS public.admin_restaurants(UUID);
CREATE OR REPLACE FUNCTION public.admin_restaurants(p_town_id UUID DEFAULT NULL)
RETURNS TABLE (id UUID, name TEXT, phone TEXT, address_line TEXT, is_open BOOLEAN, is_verified BOOLEAN,
               opens_at TIME, closes_at TIME, dish_count BIGINT, owner_id UUID)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_manage_catalog() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT s.id, s.name, s.phone_whatsapp, s.address_line, s.is_open, s.is_verified, s.opens_at, s.closes_at,
         (SELECT COUNT(*) FROM public.listings l WHERE l.shop_id = s.id AND l.deleted_at IS NULL), s.owner_id
    FROM public.shops s
   WHERE COALESCE(s.is_hub, false) = false AND s.deleted_at IS NULL AND (p_town_id IS NULL OR s.town_id = p_town_id)
   ORDER BY s.name;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_restaurants(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- Riders list also returns user_id so admin can reset the password.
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
  JOIN public.user_roles ur ON ur.user_id = dp.user_id AND ur.is_active = true
  JOIN public.roles r2 ON r2.id = ur.role_id AND r2.code = 'DELIVERY_PARTNER'
  ORDER BY dp.is_active DESC, p.full_name;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_riders() TO authenticated;
NOTIFY pgrst, 'reload schema';
