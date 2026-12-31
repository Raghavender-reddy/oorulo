-- STAGING ONLY. Test people and open hours so the order tests can run at any time of day.
-- Passwords are random and thrown away: tests act as these users through JWT claims, nobody logs in.
DO $$
DECLARE v_town uuid; v_cust uuid; v_adm uuid; v_rider uuid;
BEGIN
  SELECT id INTO v_town FROM public.towns WHERE slug = 'makthal';

  UPDATE public.shops SET opens_at = '00:00', closes_at = '23:59:59', is_open = true
   WHERE is_hub = true AND town_id = v_town;

  -- the seeded hub owner account has a password that was published in migration 014
  UPDATE auth.users SET encrypted_password = crypt(gen_random_uuid()::text, gen_salt('bf'))
   WHERE email = 'hub.makthal@oorulo.local';

  -- auth.users survives the schema reset, so clear earlier test users first
  DELETE FROM auth.users WHERE phone IN ('9000000101','9000000102','9000000103','919000000101','919000000102','919000000103')
     OR email LIKE '900000010%@%' OR email LIKE '91900000010%@%';

  v_cust  := public.create_phone_user('9000000101', 'Test Customer', gen_random_uuid()::text);
  v_adm   := public.create_phone_user('9000000102', 'Test Admin',    gen_random_uuid()::text);
  v_rider := public.create_phone_user('9000000103', 'Test Rider',    gen_random_uuid()::text);
  UPDATE public.profiles SET role = 'SUPER_ADMIN' WHERE id = v_adm;
  PERFORM public.make_rider(v_rider, 'BIKE', 'TS00AA0001', v_town);
END $$;
