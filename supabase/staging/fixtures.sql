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

-- Two partner restaurants in Makthal (dishes priced so one dish order clears the Rs 200 minimum)
DO $$
DECLARE v_town uuid; v_owner uuid; v_owner2 uuid; v_shop uuid; v_shop2 uuid;
BEGIN
  SELECT id INTO v_town FROM public.towns WHERE slug = 'makthal';
  DELETE FROM auth.users WHERE email IN ('9000000104@staff.manaoori.app','9000000105@staff.manaoori.app');
  v_owner  := public.create_phone_user('9000000104', 'Test Restaurant One', gen_random_uuid()::text);
  v_owner2 := public.create_phone_user('9000000105', 'Test Restaurant Two', gen_random_uuid()::text);
  INSERT INTO public.shops (owner_id, town_id, name, slug, category, phone_whatsapp, address_line, location, is_open, opens_at, closes_at)
  VALUES (v_owner, v_town, 'Test Biryani House', 'test-biryani-house', 'Restaurant', '9000000104', 'Main Road, Makthal',
          ST_SetSRID(ST_MakePoint(77.5140, 16.5015), 4326)::geography, true, '00:00', '23:59:59')
  RETURNING id INTO v_shop;
  INSERT INTO public.shops (owner_id, town_id, name, slug, category, phone_whatsapp, address_line, location, is_open, opens_at, closes_at)
  VALUES (v_owner2, v_town, 'Test Tiffin Centre', 'test-tiffin-centre', 'Restaurant', '9000000105', 'Bus Stand Road, Makthal',
          ST_SetSRID(ST_MakePoint(77.5120, 16.5005), 4326)::geography, true, '00:00', '23:59:59')
  RETURNING id INTO v_shop2;
  INSERT INTO public.listings (shop_id, town_id, title, category, price_paise)
  VALUES (v_shop, v_town, 'Test Chicken Biryani', 'Restaurant', 25000),
         (v_shop2, v_town, 'Test Masala Dosa', 'Restaurant', 25000);
END $$;
