-- STAGING ONLY. Order lifecycle and permission checks. Each check is recorded; the file fails at the end if any failed.
CREATE TEMP TABLE results (n serial, name text, ok boolean, detail text);
GRANT ALL ON results TO PUBLIC;
GRANT USAGE, SELECT ON SEQUENCE results_n_seq TO PUBLIC;

CREATE OR REPLACE FUNCTION pg_temp.rec(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void
LANGUAGE sql AS $$ INSERT INTO results(name, ok, detail) VALUES (p_name, p_ok, p_detail) $$;

DO $$
DECLARE
  town uuid; hub uuid; cust uuid; adm uuid; wh uuid;
  l1 uuid; l2 uuid; v1 uuid; v2 uuid;
  lat float8 := 16.5011; lng float8 := 77.5133;
  items jsonb; r jsonb; r2 jsonb; oid uuid; oid2 uuid; idem uuid := gen_random_uuid();
  phys0 int; res0 int; phys1 int; res1 int; st text; n int; msg text;
  claims_c text; claims_a text;
BEGIN
  SELECT id INTO town FROM public.towns WHERE slug='makthal';
  SELECT id INTO hub FROM public.shops WHERE is_hub AND town_id=town;
  SELECT id INTO wh FROM public.warehouses WHERE town_id=town LIMIT 1;
  SELECT id INTO cust FROM public.profiles WHERE phone='9000000101';
  SELECT id INTO adm  FROM public.profiles WHERE phone='9000000102';
  claims_c := json_build_object('sub',cust,'role','authenticated')::text;
  claims_a := json_build_object('sub',adm,'role','authenticated')::text;

  SELECT id INTO l1 FROM public.listings WHERE shop_id=hub AND title='Tomato' LIMIT 1;
  SELECT id INTO l2 FROM public.listings WHERE shop_id=hub AND title='Onion' LIMIT 1;
  SELECT pv.id INTO v1 FROM public.product_variants pv JOIN public.products p ON p.id=pv.product_id WHERE p.legacy_listing_id=l1;
  SELECT pv.id INTO v2 FROM public.product_variants pv JOIN public.products p ON p.id=pv.product_id WHERE p.legacy_listing_id=l2;
  PERFORM pg_temp.rec('setup: seeded listings, variants, stock exist', l1 IS NOT NULL AND v1 IS NOT NULL AND v2 IS NOT NULL);
  SELECT physical_qty, reserved_qty INTO phys0, res0 FROM public.inventory WHERE warehouse_id=wh AND variant_id=v1;

  -- 1. Place an order as the customer (10 x Tomato 25.00 = 250.00 + 20.00 delivery)
  items := jsonb_build_array(jsonb_build_object('listing_id', l1, 'qty', 10));
  PERFORM set_config('request.jwt.claims', claims_c, true);
  SET LOCAL ROLE authenticated;
  r := public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'Test address','9000000101',items,NULL,NULL,NULL,NULL,NULL,NULL,idem);
  RESET ROLE;
  oid := (r->>'id')::uuid;
  PERFORM pg_temp.rec('order: total is subtotal plus flat 20 delivery', (r->>'total_paise')::bigint = 27000, r::text);
  SELECT physical_qty, reserved_qty INTO phys1, res1 FROM public.inventory WHERE warehouse_id=wh AND variant_id=v1;
  PERFORM pg_temp.rec('order: stock reserved once', res1 = res0 + 10 AND phys1 = phys0, format('reserved %s->%s physical %s->%s', res0, res1, phys0, phys1));

  -- 2. Same idempotency key must not create a second order
  PERFORM set_config('request.jwt.claims', claims_c, true);
  SET LOCAL ROLE authenticated;
  r2 := public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'Test address','9000000101',items,NULL,NULL,NULL,NULL,NULL,NULL,idem);
  RESET ROLE;
  SELECT count(*) INTO n FROM public.orders WHERE buyer_id=cust AND idempotency_key=idem;
  PERFORM pg_temp.rec('idempotency: repeat returns same order, no second reservation', (r2->>'id')::uuid = oid AND n = 1
    AND (SELECT reserved_qty FROM public.inventory WHERE warehouse_id=wh AND variant_id=v1) = res0 + 10, r2::text);

  -- 3. Customer cancels while PENDING: stock must go back exactly once
  PERFORM set_config('request.jwt.claims', claims_c, true);
  SET LOCAL ROLE authenticated;
  PERFORM public.customer_cancel_order(oid, 'test cancel');
  RESET ROLE;
  SELECT status::text INTO st FROM public.orders WHERE id=oid;
  SELECT physical_qty, reserved_qty INTO phys1, res1 FROM public.inventory WHERE warehouse_id=wh AND variant_id=v1;
  PERFORM pg_temp.rec('cancel: order is CANCELLED', st='CANCELLED', st);
  PERFORM pg_temp.rec('cancel: stock restored exactly once', res1 = res0 AND phys1 = phys0, format('reserved %s (want %s) physical %s (want %s)', res1, res0, phys1, phys0));

  -- 4. Full happy path: customer orders, admin confirms, prepares, sends, delivers
  PERFORM set_config('request.jwt.claims', claims_c, true);
  SET LOCAL ROLE authenticated;
  r := public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'Test address','9000000101',
        jsonb_build_array(jsonb_build_object('listing_id', l2, 'qty', 8)),NULL,NULL,NULL,NULL,NULL,NULL,gen_random_uuid());
  RESET ROLE;
  oid2 := (r->>'id')::uuid;
  SELECT physical_qty, reserved_qty INTO phys0, res0 FROM public.inventory WHERE warehouse_id=wh AND variant_id=v2;
  PERFORM pg_temp.rec('flow: second order created and onion stock reserved', res0 >= 8, format('reserved %s', res0));

  -- customer cannot confirm their own order
  BEGIN
    PERFORM set_config('request.jwt.claims', claims_c, true);
    SET LOCAL ROLE authenticated;
    PERFORM public.transition_order_status(oid2, 'CONFIRMED', 'self confirm');
    RESET ROLE;
    PERFORM pg_temp.rec('security: customer cannot confirm own order', false, 'it was allowed');
  EXCEPTION WHEN assert_failure OR others THEN
    RESET ROLE;
    PERFORM pg_temp.rec('security: customer cannot confirm own order', true, SQLERRM);
  END;

  PERFORM set_config('request.jwt.claims', claims_a, true);
  SET LOCAL ROLE authenticated;
  PERFORM public.transition_order_status(oid2, 'CONFIRMED', 'ok');
  RESET ROLE;

  -- after confirmation the customer can no longer cancel
  BEGIN
    PERFORM set_config('request.jwt.claims', claims_c, true);
    SET LOCAL ROLE authenticated;
    PERFORM public.customer_cancel_order(oid2, 'too late');
    RESET ROLE;
    SELECT status::text INTO st FROM public.orders WHERE id=oid2;
    PERFORM pg_temp.rec('rule: customer cannot cancel after confirmation', st <> 'CANCELLED', st);
  EXCEPTION WHEN assert_failure OR others THEN
    RESET ROLE;
    PERFORM pg_temp.rec('rule: customer cannot cancel after confirmation', true, SQLERRM);
  END;

  BEGIN
    PERFORM set_config('request.jwt.claims', claims_a, true);
    SET LOCAL ROLE authenticated;
    PERFORM public.transition_order_status(oid2, 'PREPARING', 'packing');
    PERFORM public.transition_order_status(oid2, 'OUT_FOR_DELIVERY', 'on the way');
    PERFORM public.transition_order_status(oid2, 'DELIVERED', 'done');
    RESET ROLE;
    SELECT status::text INTO st FROM public.orders WHERE id=oid2;
    PERFORM pg_temp.rec('flow: PENDING to DELIVERED through every step', st='DELIVERED', st);
  EXCEPTION WHEN assert_failure OR others THEN
    RESET ROLE;
    PERFORM pg_temp.rec('flow: PENDING to DELIVERED through every step', false, SQLERRM);
  END;
  SELECT physical_qty, reserved_qty INTO phys1, res1 FROM public.inventory WHERE warehouse_id=wh AND variant_id=v2;
  PERFORM pg_temp.rec('flow: delivered stock leaves the shelf and is not left reserved', res1 = res0 - 8 AND phys1 = phys0 - 8,
    format('reserved %s->%s physical %s->%s (want reserved %s physical %s)', res0, res1, phys0, phys1, res0-8, phys0-8));

  -- 5. Rules the server must enforce
  BEGIN
    PERFORM set_config('request.jwt.claims', claims_c, true); SET LOCAL ROLE authenticated;
    PERFORM public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'x','9000000101',
      jsonb_build_array(jsonb_build_object('listing_id', l1, 'qty', 10, 'service_slug', 'food')),NULL,NULL,NULL,NULL,NULL,NULL,gen_random_uuid());
    RESET ROLE; PERFORM pg_temp.rec('rule: food item cannot ride in a grocery order', false, 'accepted');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('rule: food item cannot ride in a grocery order', true, SQLERRM); END;

  BEGIN
    PERFORM set_config('request.jwt.claims', claims_c, true); SET LOCAL ROLE authenticated;
    PERFORM public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'x','9000000101',
      jsonb_build_array(jsonb_build_object('listing_id', l1, 'qty', 1)),NULL,NULL,NULL,NULL,NULL,NULL,gen_random_uuid());
    RESET ROLE; PERFORM pg_temp.rec('rule: below Rs 200 minimum is refused', false, 'accepted');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('rule: below Rs 200 minimum is refused', true, SQLERRM); END;

  BEGIN
    PERFORM set_config('request.jwt.claims', claims_c, true); SET LOCAL ROLE authenticated;
    PERFORM public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'x','9000000101',
      jsonb_build_array(jsonb_build_object('listing_id', l1, 'qty', 0)),NULL,NULL,NULL,NULL,NULL,NULL,gen_random_uuid());
    RESET ROLE; PERFORM pg_temp.rec('rule: zero quantity is refused', false, 'accepted');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('rule: zero quantity is refused', true, SQLERRM); END;

  BEGIN
    PERFORM set_config('request.jwt.claims', claims_c, true); SET LOCAL ROLE authenticated;
    PERFORM public.create_order_v5(town,'COD',lat,lng,20,17.9,78.9,'far away','9000000101',items,NULL,NULL,NULL,NULL,'Mom','9000000000',gen_random_uuid());
    RESET ROLE; PERFORM pg_temp.rec('rule: drop point outside delivery area is refused', false, 'accepted');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('rule: drop point outside delivery area is refused', true, SQLERRM); END;

  BEGIN
    PERFORM set_config('request.jwt.claims', claims_c, true); SET LOCAL ROLE authenticated;
    PERFORM public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'x','9000000101',
      jsonb_build_array(jsonb_build_object('listing_id', l1, 'qty', 100000)),NULL,NULL,NULL,NULL,NULL,NULL,gen_random_uuid());
    RESET ROLE; PERFORM pg_temp.rec('rule: ordering more than the stock is refused', false, 'accepted');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('rule: ordering more than the stock is refused', true, SQLERRM); END;

  -- 6. Permissions
  BEGIN
    PERFORM set_config('request.jwt.claims', claims_c, true); SET LOCAL ROLE authenticated;
    PERFORM public.reserve_stock_atomic(wh, v1, 1, oid);
    RESET ROLE; PERFORM pg_temp.rec('security: customer cannot reserve stock directly', false, 'allowed');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('security: customer cannot reserve stock directly', true, SQLERRM); END;

  BEGIN
    PERFORM set_config('request.jwt.claims', claims_c, true); SET LOCAL ROLE authenticated;
    PERFORM public.enqueue_notification(adm, 'fake', 'fake', 'PROMO', NULL::text);
    RESET ROLE; PERFORM pg_temp.rec('security: customer cannot inject notifications', false, 'allowed');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('security: customer cannot inject notifications', true, SQLERRM); END;

  BEGIN
    SET LOCAL ROLE anon;
    PERFORM public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'x','9000000101',items,NULL,NULL,NULL,NULL,NULL,NULL,gen_random_uuid());
    RESET ROLE; PERFORM pg_temp.rec('security: guest cannot place an order', false, 'allowed');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('security: guest cannot place an order', true, SQLERRM); END;

  BEGIN
    PERFORM set_config('request.jwt.claims', claims_c, true); SET LOCAL ROLE authenticated;
    UPDATE public.profiles SET role = 'SELLER' WHERE id = cust;
    GET DIAGNOSTICS n = ROW_COUNT;
    RESET ROLE; PERFORM pg_temp.rec('security: customer cannot change own role', false, 'rows='||n);
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('security: customer cannot change own role', true, SQLERRM); END;

  BEGIN
    PERFORM set_config('request.jwt.claims', claims_c, true); SET LOCAL ROLE authenticated;
    PERFORM public.write_off_expired_stock(wh);
    RESET ROLE; PERFORM pg_temp.rec('security: customer cannot write off stock', false, 'allowed');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('security: customer cannot write off stock', true, SQLERRM); END;

  BEGIN
    PERFORM set_config('request.jwt.claims', claims_c, true); SET LOCAL ROLE authenticated;
    PERFORM public.create_phone_user('9000000999', 'Squatter', 'password123');
    RESET ROLE; PERFORM pg_temp.rec('security: customer cannot create accounts for other numbers', false, 'allowed');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('security: customer cannot create accounts for other numbers', true, SQLERRM); END;

  -- 7. Customers must not edit orders directly (payment, totals, status, delete)
  BEGIN
    PERFORM set_config('request.jwt.claims', claims_c, true); SET LOCAL ROLE authenticated;
    UPDATE public.orders SET payment_status='PAID', total_paise=100 WHERE id=oid2;
    GET DIAGNOSTICS n = ROW_COUNT;
    RESET ROLE; PERFORM pg_temp.rec('security: customer cannot mark own order paid or change total', n = 0, 'rows='||n);
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('security: customer cannot mark own order paid or change total', true, SQLERRM); END;

  BEGIN
    PERFORM set_config('request.jwt.claims', claims_c, true); SET LOCAL ROLE authenticated;
    DELETE FROM public.orders WHERE id=oid2;
    GET DIAGNOSTICS n = ROW_COUNT;
    RESET ROLE; PERFORM pg_temp.rec('security: customer cannot delete an order', n = 0, 'rows='||n);
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('security: customer cannot delete an order', true, SQLERRM); END;
END $$;

-- Rider and payment-collection flow
DO $$
DECLARE
  town uuid; hub uuid; cust uuid; adm uuid; rider_u uuid; partner uuid; wh uuid;
  l2 uuid; v2 uuid; lat float8 := 16.5011; lng float8 := 77.5133;
  r jsonb; oid uuid; fid uuid; run uuid; st text; pay text; n int;
  tot bigint; cc text; ca text; cr text; phys0 int; res0 int; res1 int; v_status text;
BEGIN
  SELECT id INTO town FROM public.towns WHERE slug='makthal';
  SELECT id INTO hub FROM public.shops WHERE is_hub AND town_id=town;
  SELECT id INTO wh FROM public.warehouses WHERE town_id=town LIMIT 1;
  SELECT id INTO cust FROM public.profiles WHERE phone='9000000101';
  SELECT id INTO adm FROM public.profiles WHERE phone='9000000102';
  SELECT id INTO rider_u FROM public.profiles WHERE phone='9000000103';
  SELECT id INTO partner FROM public.delivery_partners WHERE user_id=rider_u;
  SELECT id INTO l2 FROM public.listings WHERE shop_id=hub AND title='Onion' LIMIT 1;
  cc := json_build_object('sub',cust,'role','authenticated')::text;
  ca := json_build_object('sub',adm,'role','authenticated')::text;
  cr := json_build_object('sub',rider_u,'role','authenticated')::text;
  PERFORM pg_temp.rec('rider setup: test rider has a delivery partner record', partner IS NOT NULL);

  PERFORM set_config('request.jwt.claims', cc, true); SET LOCAL ROLE authenticated;
  r := public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'Test address','9000000101',
        jsonb_build_array(jsonb_build_object('listing_id', l2, 'qty', 8)),NULL,NULL,NULL,NULL,NULL,NULL,gen_random_uuid());
  RESET ROLE;
  oid := (r->>'id')::uuid;
  SELECT id INTO fid FROM public.order_fulfillments WHERE order_id=oid LIMIT 1;
  SELECT total_paise INTO tot FROM public.orders WHERE id=oid;
  PERFORM pg_temp.rec('rider: order has a fulfillment leg', fid IS NOT NULL);

  -- cannot hand a PENDING order to a rider
  BEGIN
    PERFORM set_config('request.jwt.claims', ca, true); SET LOCAL ROLE authenticated;
    PERFORM public.admin_assign_rider(oid, partner);
    RESET ROLE; PERFORM pg_temp.rec('rider: cannot assign a rider to a PENDING order', false, 'allowed');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('rider: cannot assign a rider to a PENDING order', true, SQLERRM); END;

  PERFORM set_config('request.jwt.claims', ca, true); SET LOCAL ROLE authenticated;
  PERFORM public.transition_order_status(oid, 'CONFIRMED', 'ok');
  RESET ROLE;

  -- customer cannot assign riders
  BEGIN
    PERFORM set_config('request.jwt.claims', cc, true); SET LOCAL ROLE authenticated;
    PERFORM public.admin_assign_rider(oid, partner);
    RESET ROLE; PERFORM pg_temp.rec('security: customer cannot assign a rider', false, 'allowed');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('security: customer cannot assign a rider', true, SQLERRM); END;

  PERFORM set_config('request.jwt.claims', ca, true); SET LOCAL ROLE authenticated;
  run := public.admin_assign_rider(oid, partner);
  RESET ROLE;
  PERFORM pg_temp.rec('rider: admin assigns a rider and a run is created', run IS NOT NULL);

  -- someone else cannot drive this run
  BEGIN
    PERFORM set_config('request.jwt.claims', cc, true); SET LOCAL ROLE authenticated;
    PERFORM public.rider_picked_up(run);
    RESET ROLE; PERFORM pg_temp.rec('security: another user cannot mark pickup on this run', false, 'allowed');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('security: another user cannot mark pickup on this run', true, SQLERRM); END;

  PERFORM set_config('request.jwt.claims', cr, true); SET LOCAL ROLE authenticated;
  PERFORM public.rider_picked_up(run);
  RESET ROLE;
  SELECT status::text INTO st FROM public.delivery_runs WHERE id=run;
  PERFORM pg_temp.rec('rider: pickup moves run to IN_TRANSIT', st='IN_TRANSIT', st);

  -- the customer must not be able to confirm their own delivery and mark it paid
  BEGIN
    PERFORM set_config('request.jwt.claims', cc, true); SET LOCAL ROLE authenticated;
    PERFORM public.confirm_delivery_collection(fid, 'COD_CASH', tot, 'self');
    RESET ROLE;
    SELECT payment_status::text INTO pay FROM public.orders WHERE id=oid;
    PERFORM pg_temp.rec('security: customer cannot confirm own delivery or payment', false, 'allowed, payment='||pay);
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('security: customer cannot confirm own delivery or payment', true, SQLERRM); END;

  SELECT physical_qty, reserved_qty INTO phys0, res0 FROM public.inventory WHERE warehouse_id=wh AND variant_id=(SELECT pv.id FROM public.product_variants pv JOIN public.products p ON p.id=pv.product_id WHERE p.legacy_listing_id=l2);

  -- wrong amount must be refused (rider cannot under-report cash)
  BEGIN
    PERFORM set_config('request.jwt.claims', cr, true); SET LOCAL ROLE authenticated;
    PERFORM public.confirm_delivery_collection(fid, 'COD_CASH', 100, 'short');
    RESET ROLE; PERFORM pg_temp.rec('rider: collected amount must match order total', false, 'accepted');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('rider: collected amount must match order total', true, SQLERRM); END;

  BEGIN
    PERFORM set_config('request.jwt.claims', cr, true); SET LOCAL ROLE authenticated;
    PERFORM public.confirm_delivery_collection(fid, 'COD_CASH', tot, 'collected');
    RESET ROLE;
    SELECT status::text, payment_status::text INTO st, pay FROM public.orders WHERE id=oid;
    PERFORM pg_temp.rec('rider: delivery with COD collection marks order DELIVERED and PAID', st='DELIVERED' AND pay='PAID', st||' / '||pay);
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('rider: delivery with COD collection marks order DELIVERED and PAID', false, SQLERRM); END;

  BEGIN
    PERFORM set_config('request.jwt.claims', cr, true); SET LOCAL ROLE authenticated;
    PERFORM public.confirm_delivery_collection(fid, 'COD_CASH', tot, 'again');
    RESET ROLE; PERFORM pg_temp.rec('rider: payment cannot be recorded twice', false, 'accepted');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('rider: payment cannot be recorded twice', true, SQLERRM); END;

  SELECT reserved_qty INTO res1 FROM public.inventory WHERE warehouse_id=wh AND variant_id=(SELECT pv.id FROM public.product_variants pv JOIN public.products p ON p.id=pv.product_id WHERE p.legacy_listing_id=l2);
  PERFORM pg_temp.rec('rider: stock consumed when delivered through the rider path', res1 = res0 - 8, format('reserved %s->%s', res0, res1));
END $$;

-- Restaurant (food) orders: one restaurant per order, never mixed with grocery
DO $$
DECLARE
  town uuid; hub uuid; cust uuid; lf1 uuid; lf2 uuid; lg uuid; wh uuid; r jsonb; oid uuid;
  lat float8 := 16.5011; lng float8 := 77.5133; legs text; inv_before int; inv_after int; n int; oshop uuid;
  cc text;
BEGIN
  SELECT id INTO town FROM public.towns WHERE slug='makthal';
  SELECT id INTO hub FROM public.shops WHERE is_hub AND town_id=town;
  SELECT id INTO wh FROM public.warehouses WHERE town_id=town LIMIT 1;
  SELECT id INTO cust FROM public.profiles WHERE phone='9000000101';
  SELECT id INTO lf1 FROM public.listings WHERE title='Test Chicken Biryani';
  SELECT id INTO lf2 FROM public.listings WHERE title='Test Masala Dosa';
  SELECT id INTO lg FROM public.listings WHERE shop_id=hub AND title='Tomato' LIMIT 1;
  cc := json_build_object('sub',cust,'role','authenticated')::text;
  PERFORM pg_temp.rec('food setup: restaurant dishes exist', lf1 IS NOT NULL AND lf2 IS NOT NULL);
  SELECT COALESCE(sum(reserved_qty),0) INTO inv_before FROM public.inventory;

  BEGIN
    PERFORM set_config('request.jwt.claims', cc, true); SET LOCAL ROLE authenticated;
    r := public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'Test address','9000000101',
      jsonb_build_array(jsonb_build_object('listing_id', lf1, 'qty', 1, 'service_slug', 'food')),NULL,NULL,NULL,NULL,NULL,NULL,gen_random_uuid());
    RESET ROLE;
    oid := (r->>'id')::uuid;
    SELECT string_agg(service_slug||':'||leg_type, ',') INTO legs FROM public.order_fulfillments WHERE order_id=oid;
    PERFORM pg_temp.rec('food: single-restaurant order is accepted with a restaurant leg', legs = 'food:RESTAURANT_FOOD' AND (r->>'total_paise')::bigint = 27000, legs||' total='||(r->>'total_paise'));
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('food: single-restaurant order is accepted with a restaurant leg', false, SQLERRM); END;

  SELECT COALESCE(sum(reserved_qty),0) INTO inv_after FROM public.inventory;
  PERFORM pg_temp.rec('food: restaurant order does not touch hub stock', inv_after = inv_before, format('%s -> %s', inv_before, inv_after));

  BEGIN
    PERFORM set_config('request.jwt.claims', cc, true); SET LOCAL ROLE authenticated;
    PERFORM public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'x','9000000101',
      jsonb_build_array(jsonb_build_object('listing_id', lf1, 'qty', 1, 'service_slug', 'food'),
                        jsonb_build_object('listing_id', lg, 'qty', 10)),NULL,NULL,NULL,NULL,NULL,NULL,gen_random_uuid());
    RESET ROLE; PERFORM pg_temp.rec('food: grocery plus food in one order is refused', false, 'accepted');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('food: grocery plus food in one order is refused', true, SQLERRM); END;

  BEGIN
    PERFORM set_config('request.jwt.claims', cc, true); SET LOCAL ROLE authenticated;
    PERFORM public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'x','9000000101',
      jsonb_build_array(jsonb_build_object('listing_id', lf1, 'qty', 1, 'service_slug', 'food'),
                        jsonb_build_object('listing_id', lf2, 'qty', 1, 'service_slug', 'food')),NULL,NULL,NULL,NULL,NULL,NULL,gen_random_uuid());
    RESET ROLE; PERFORM pg_temp.rec('food: two restaurants in one order is refused', false, 'accepted');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('food: two restaurants in one order is refused', true, SQLERRM); END;
END $$;

-- Admin on/off switches must be enforced by the server
DO $$
DECLARE town uuid; hub uuid; cust uuid; lf1 uuid; lg uuid; cc text; lat float8 := 16.5011; lng float8 := 77.5133; ok boolean;
BEGIN
  SELECT id INTO town FROM public.towns WHERE slug='makthal';
  SELECT id INTO hub FROM public.shops WHERE is_hub AND town_id=town;
  SELECT id INTO cust FROM public.profiles WHERE phone='9000000101';
  SELECT id INTO lf1 FROM public.listings WHERE title='Test Chicken Biryani';
  SELECT id INTO lg FROM public.listings WHERE shop_id=hub AND title='Tomato' LIMIT 1;
  cc := json_build_object('sub',cust,'role','authenticated')::text;

  UPDATE public.services SET is_enabled_globally=false WHERE slug='food';
  BEGIN
    PERFORM set_config('request.jwt.claims', cc, true); SET LOCAL ROLE authenticated;
    PERFORM public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'x','9000000101',
      jsonb_build_array(jsonb_build_object('listing_id', lf1, 'qty', 1, 'service_slug', 'food')),NULL,NULL,NULL,NULL,NULL,NULL,gen_random_uuid());
    RESET ROLE; PERFORM pg_temp.rec('switch: disabled restaurants service refuses food orders', false, 'accepted');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('switch: disabled restaurants service refuses food orders', true, SQLERRM); END;
  UPDATE public.services SET is_enabled_globally=true WHERE slug='food';

  UPDATE public.service_configs SET is_enabled=false WHERE town_id=town AND service_id=(SELECT id FROM public.services WHERE slug='grocery');
  BEGIN
    PERFORM set_config('request.jwt.claims', cc, true); SET LOCAL ROLE authenticated;
    PERFORM public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'x','9000000101',
      jsonb_build_array(jsonb_build_object('listing_id', lg, 'qty', 10)),NULL,NULL,NULL,NULL,NULL,NULL,gen_random_uuid());
    RESET ROLE; PERFORM pg_temp.rec('switch: grocery switched off for the town refuses grocery orders', false, 'accepted');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('switch: grocery switched off for the town refuses grocery orders', true, SQLERRM); END;
  UPDATE public.service_configs SET is_enabled=true WHERE town_id=town AND service_id=(SELECT id FROM public.services WHERE slug='grocery');

  BEGIN
    PERFORM set_config('request.jwt.claims', cc, true); SET LOCAL ROLE authenticated;
    PERFORM public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'x','9000000101',
      jsonb_build_array(jsonb_build_object('listing_id', lg, 'qty', 10)),NULL,NULL,NULL,NULL,NULL,NULL,gen_random_uuid());
    RESET ROLE; PERFORM pg_temp.rec('switch: switching back on allows orders again', true);
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('switch: switching back on allows orders again', false, SQLERRM); END;
END $$;

-- Restaurant owner and rider flow for a food order
DO $$
DECLARE
  town uuid; cust uuid; adm uuid; own1 uuid; own2 uuid; rider_u uuid; partner uuid; lf1 uuid;
  cc text; ca text; c1 text; c2 text; cr text; r jsonb; oid uuid; oid2 uuid; fid uuid; fid2 uuid; run uuid; tot bigint;
  st text; pay text; lat float8 := 16.5011; lng float8 := 77.5133;
BEGIN
  SELECT id INTO town FROM public.towns WHERE slug='makthal';
  SELECT id INTO cust FROM public.profiles WHERE phone='9000000101';
  SELECT id INTO adm FROM public.profiles WHERE phone='9000000102';
  SELECT id INTO rider_u FROM public.profiles WHERE phone='9000000103';
  SELECT id INTO own1 FROM public.profiles WHERE phone='9000000104';
  SELECT id INTO own2 FROM public.profiles WHERE phone='9000000105';
  SELECT id INTO partner FROM public.delivery_partners WHERE user_id=rider_u;
  SELECT id INTO lf1 FROM public.listings WHERE title='Test Chicken Biryani';
  cc := json_build_object('sub',cust,'role','authenticated')::text;
  ca := json_build_object('sub',adm,'role','authenticated')::text;
  c1 := json_build_object('sub',own1,'role','authenticated')::text;
  c2 := json_build_object('sub',own2,'role','authenticated')::text;
  cr := json_build_object('sub',rider_u,'role','authenticated')::text;

  PERFORM set_config('request.jwt.claims', cc, true); SET LOCAL ROLE authenticated;
  r := public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'Test address','9000000101',
    jsonb_build_array(jsonb_build_object('listing_id', lf1, 'qty', 1, 'service_slug', 'food')),NULL,NULL,NULL,NULL,NULL,NULL,gen_random_uuid());
  RESET ROLE;
  oid := (r->>'id')::uuid; tot := (r->>'total_paise')::bigint;
  SELECT id INTO fid FROM public.order_fulfillments WHERE order_id=oid;

  -- people who do not own the restaurant cannot touch the leg
  BEGIN
    PERFORM set_config('request.jwt.claims', c2, true); SET LOCAL ROLE authenticated;
    PERFORM public.transition_fulfillment_leg(fid, 'CONFIRMED', NULL);
    RESET ROLE; PERFORM pg_temp.rec('security: another restaurant cannot accept this order', false, 'allowed');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('security: another restaurant cannot accept this order', true, SQLERRM); END;
  BEGIN
    PERFORM set_config('request.jwt.claims', cc, true); SET LOCAL ROLE authenticated;
    PERFORM public.transition_fulfillment_leg(fid, 'CONFIRMED', NULL);
    RESET ROLE; PERFORM pg_temp.rec('security: customer cannot accept their own restaurant order', false, 'allowed');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('security: customer cannot accept their own restaurant order', true, SQLERRM); END;

  -- owner walks the kitchen steps
  BEGIN
    PERFORM set_config('request.jwt.claims', c1, true); SET LOCAL ROLE authenticated;
    PERFORM public.transition_fulfillment_leg(fid, 'CONFIRMED', NULL);
    PERFORM public.transition_fulfillment_leg(fid, 'PREPARING', NULL);
    PERFORM public.transition_fulfillment_leg(fid, 'READY_FOR_PICKUP', NULL);
    RESET ROLE;
    SELECT status::text INTO st FROM public.orders WHERE id=oid;
    PERFORM pg_temp.rec('food: owner accepts, prepares, marks ready; order shows PREPARING', st='PREPARING', st);
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('food: owner accepts, prepares, marks ready; order shows PREPARING', false, SQLERRM); END;

  BEGIN
    PERFORM set_config('request.jwt.claims', c1, true); SET LOCAL ROLE authenticated;
    PERFORM public.transition_fulfillment_leg(fid, 'DELIVERED', NULL);
    RESET ROLE; PERFORM pg_temp.rec('security: restaurant owner cannot mark own order delivered', false, 'allowed');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('security: restaurant owner cannot mark own order delivered', true, SQLERRM); END;

  -- admin hands the ready food to a rider, rider delivers and collects cash
  PERFORM set_config('request.jwt.claims', ca, true); SET LOCAL ROLE authenticated;
  run := public.assign_delivery_run_atomic(partner, ARRAY[fid], 'SEPARATE');
  RESET ROLE;
  PERFORM pg_temp.rec('food: admin assigns a rider to the ready restaurant leg', run IS NOT NULL);
  BEGIN
    PERFORM set_config('request.jwt.claims', cr, true); SET LOCAL ROLE authenticated;
    PERFORM public.rider_picked_up(run);
    PERFORM public.confirm_delivery_collection(fid, 'COD_CASH', tot, 'collected');
    RESET ROLE;
    SELECT status::text, payment_status::text INTO st, pay FROM public.orders WHERE id=oid;
    PERFORM pg_temp.rec('food: rider delivers and collects; order DELIVERED and PAID', st='DELIVERED' AND pay='PAID', st||' / '||pay);
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('food: rider delivers and collects; order DELIVERED and PAID', false, SQLERRM); END;

  -- a restaurant that rejects the order must not leave the customer waiting forever
  PERFORM set_config('request.jwt.claims', cc, true); SET LOCAL ROLE authenticated;
  r := public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'Test address','9000000101',
    jsonb_build_array(jsonb_build_object('listing_id', lf1, 'qty', 1, 'service_slug', 'food')),NULL,NULL,NULL,NULL,NULL,NULL,gen_random_uuid());
  RESET ROLE;
  oid2 := (r->>'id')::uuid;
  SELECT id INTO fid2 FROM public.order_fulfillments WHERE order_id=oid2;
  PERFORM set_config('request.jwt.claims', c1, true); SET LOCAL ROLE authenticated;
  PERFORM public.transition_fulfillment_leg(fid2, 'REJECTED', 'closed today');
  RESET ROLE;
  SELECT status::text INTO st FROM public.orders WHERE id=oid2;
  PERFORM pg_temp.rec('food: restaurant rejection cancels the customer order', st='CANCELLED', st);
END $$;

-- Prepaid (manual UPI verified) order and the rider desk function
DO $$
DECLARE
  town uuid; hub uuid; cust uuid; adm uuid; rider_u uuid; partner uuid; l2 uuid; oid uuid; oid3 uuid; fid uuid; run uuid; tot bigint;
  cc text; ca text; cr text; r jsonb; st text; pay text; lat float8 := 16.5011; lng float8 := 77.5133;
BEGIN
  SELECT id INTO town FROM public.towns WHERE slug='makthal';
  SELECT id INTO hub FROM public.shops WHERE is_hub AND town_id=town;
  SELECT id INTO cust FROM public.profiles WHERE phone='9000000101';
  SELECT id INTO adm FROM public.profiles WHERE phone='9000000102';
  SELECT id INTO rider_u FROM public.profiles WHERE phone='9000000103';
  SELECT id INTO partner FROM public.delivery_partners WHERE user_id=rider_u;
  SELECT id INTO l2 FROM public.listings WHERE shop_id=hub AND title='Onion' LIMIT 1;
  cc := json_build_object('sub',cust,'role','authenticated')::text;
  ca := json_build_object('sub',adm,'role','authenticated')::text;
  cr := json_build_object('sub',rider_u,'role','authenticated')::text;

  PERFORM set_config('request.jwt.claims', cc, true); SET LOCAL ROLE authenticated;
  r := public.create_order_v5(town,'UPI_QR',lat,lng,20,lat,lng,'Test address','9000000101',
        jsonb_build_array(jsonb_build_object('listing_id', l2, 'qty', 8)),NULL,NULL,NULL,NULL,NULL,NULL,gen_random_uuid());
  RESET ROLE;
  oid := (r->>'id')::uuid; tot := (r->>'total_paise')::bigint;
  SELECT id INTO fid FROM public.order_fulfillments WHERE order_id=oid;

  -- customer can say "I paid" but cannot mark it PAID
  BEGIN
    PERFORM set_config('request.jwt.claims', cc, true); SET LOCAL ROLE authenticated;
    PERFORM public.mark_order_payment_status(oid, 'PENDING_VERIFICATION');
    RESET ROLE; PERFORM pg_temp.rec('upi: customer can flag payment as pending verification', true);
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('upi: customer can flag payment as pending verification', false, SQLERRM); END;
  BEGIN
    PERFORM set_config('request.jwt.claims', cc, true); SET LOCAL ROLE authenticated;
    PERFORM public.mark_order_payment_status(oid, 'PAID');
    RESET ROLE; PERFORM pg_temp.rec('security: customer cannot mark a UPI order PAID', false, 'allowed');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('security: customer cannot mark a UPI order PAID', true, SQLERRM); END;

  -- admin verifies the UPI payment, confirms the order and hands it to the rider
  PERFORM set_config('request.jwt.claims', ca, true); SET LOCAL ROLE authenticated;
  PERFORM public.mark_order_payment_status(oid, 'PAID');
  PERFORM public.transition_order_status(oid, 'CONFIRMED', 'ok');
  run := public.admin_assign_rider(oid, partner);
  RESET ROLE;
  SELECT payment_status::text INTO pay FROM public.orders WHERE id=oid;
  PERFORM pg_temp.rec('upi: admin marks verified payment PAID', pay='PAID', pay);

  PERFORM set_config('request.jwt.claims', cr, true); SET LOCAL ROLE authenticated;
  PERFORM public.rider_picked_up(run);
  RESET ROLE;
  BEGIN
    PERFORM set_config('request.jwt.claims', cr, true); SET LOCAL ROLE authenticated;
    PERFORM public.rider_confirm_payment(oid, 'UPI_DOOR', 0, NULL);
    RESET ROLE;
    SELECT status::text INTO st FROM public.orders WHERE id=oid;
    PERFORM pg_temp.rec('upi: rider delivers an already paid order without collecting money', st='DELIVERED'
      AND NOT EXISTS (SELECT 1 FROM public.payment_transactions WHERE order_id=oid AND amount_paise>0), st);
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('upi: rider delivers an already paid order without collecting money', false, SQLERRM); END;

  -- COD through the rider desk function: wrong amount refused, exact amount accepted
  PERFORM set_config('request.jwt.claims', cc, true); SET LOCAL ROLE authenticated;
  r := public.create_order_v5(town,'COD',lat,lng,20,lat,lng,'Test address','9000000101',
        jsonb_build_array(jsonb_build_object('listing_id', l2, 'qty', 8)),NULL,NULL,NULL,NULL,NULL,NULL,gen_random_uuid());
  RESET ROLE;
  oid3 := (r->>'id')::uuid; tot := (r->>'total_paise')::bigint;
  PERFORM set_config('request.jwt.claims', ca, true); SET LOCAL ROLE authenticated;
  PERFORM public.transition_order_status(oid3, 'CONFIRMED', 'ok');
  run := public.admin_assign_rider(oid3, partner);
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', cr, true); SET LOCAL ROLE authenticated;
  PERFORM public.rider_picked_up(run);
  RESET ROLE;
  BEGIN
    PERFORM set_config('request.jwt.claims', cr, true); SET LOCAL ROLE authenticated;
    PERFORM public.rider_confirm_payment(oid3, 'COD_CASH', 100, NULL);
    RESET ROLE; PERFORM pg_temp.rec('rider desk: wrong cash amount is refused', false, 'accepted');
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('rider desk: wrong cash amount is refused', true, SQLERRM); END;
  BEGIN
    PERFORM set_config('request.jwt.claims', cr, true); SET LOCAL ROLE authenticated;
    PERFORM public.rider_confirm_payment(oid3, 'COD_CASH', tot, NULL);
    RESET ROLE;
    SELECT status::text, payment_status::text INTO st, pay FROM public.orders WHERE id=oid3;
    PERFORM pg_temp.rec('rider desk: exact cash amount delivers the order and marks it PAID', st='DELIVERED' AND pay='PAID', st||' / '||pay);
  EXCEPTION WHEN assert_failure OR others THEN RESET ROLE; PERFORM pg_temp.rec('rider desk: exact cash amount delivers the order and marks it PAID', false, SQLERRM); END;
END $$;

SELECT n, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS result, name, left(detail, 110) AS detail FROM results ORDER BY n;

DO $$
DECLARE bad int;
BEGIN
  SELECT count(*) INTO bad FROM results WHERE NOT ok;
  IF bad > 0 THEN RAISE EXCEPTION '% lifecycle checks failed', bad; END IF;
END $$;
