-- Turning a service off in Admin only hid it in the app; the order function still accepted it. Enforce the switches server-side.
CREATE OR REPLACE FUNCTION public.create_order_v5(
  p_town_id uuid, p_payment_method payment_method, p_device_lat double precision, p_device_lng double precision,
  p_device_accuracy_m double precision, p_drop_lat double precision, p_drop_lng double precision,
  p_delivery_address text, p_buyer_phone text, p_items jsonb, p_notes text DEFAULT NULL::text,
  p_coupon_code text DEFAULT NULL::text, p_address_id uuid DEFAULT NULL::uuid, p_service_slot text DEFAULT NULL::text,
  p_receiver_name text DEFAULT NULL::text, p_receiver_phone text DEFAULT NULL::text, p_idempotency_key uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_result JSONB;
  v_order_id UUID;
  v_item BIGINT;
  v_cart BIGINT;
  v_discount BIGINT;
  v_total BIGINT;
  v_kinds INT;
  v_shops INT;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Cart cannot be empty' USING ERRCODE = 'P0002';
  END IF;
  -- One order is either all grocery (hub) or food from ONE restaurant. Never a mix.
  SELECT count(DISTINCT COALESCE(NULLIF(i->>'service_slug', ''), 'grocery')) INTO v_kinds
    FROM jsonb_array_elements(p_items) i;
  IF v_kinds > 1 THEN
    RAISE EXCEPTION 'Grocery and restaurant items must be ordered separately' USING ERRCODE = 'P0003';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_items) i
    WHERE COALESCE(NULLIF(i->>'service_slug', ''), 'grocery') NOT IN ('grocery', 'food')
  ) THEN
    RAISE EXCEPTION 'This item cannot be ordered here' USING ERRCODE = 'P0003';
  END IF;
  -- Admin on/off switches are enforced here, not only hidden in the app.
  IF EXISTS (
    SELECT 1
      FROM (SELECT DISTINCT COALESCE(NULLIF(i->>'service_slug', ''), 'grocery') AS slug FROM jsonb_array_elements(p_items) i) k
      LEFT JOIN public.services sv ON sv.slug = k.slug
      LEFT JOIN public.service_configs sc ON sc.service_id = sv.id AND sc.town_id = p_town_id
     WHERE sv.id IS NULL OR sv.is_enabled_globally = false OR COALESCE(sc.is_enabled, true) = false
  ) THEN
    RAISE EXCEPTION 'This service is not available right now' USING ERRCODE = 'P0019';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) i WHERE i->>'service_slug' = 'food') THEN
    SELECT count(DISTINCT l.shop_id) INTO v_shops
      FROM jsonb_array_elements(p_items) i
      JOIN public.listings l ON l.id = (i->>'listing_id')::uuid;
    IF v_shops <> 1 THEN
      RAISE EXCEPTION 'Order food from one restaurant at a time' USING ERRCODE = 'P0003';
    END IF;
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_items) i
      JOIN public.listings l ON l.id = (i->>'listing_id')::uuid
      JOIN public.shops s ON s.id = l.shop_id
      WHERE s.is_hub = true
    ) THEN
      RAISE EXCEPTION 'This item is not a restaurant dish' USING ERRCODE = 'P0003';
    END IF;
  END IF;

  v_result := public.create_order_v4(
    p_town_id, p_payment_method, p_device_lat, p_device_lng, p_device_accuracy_m,
    p_drop_lat, p_drop_lng, p_delivery_address, p_buyer_phone, p_items,
    p_notes, p_coupon_code, p_address_id, p_service_slot, p_receiver_name, p_receiver_phone,
    p_idempotency_key
  );
  IF COALESCE((v_result->>'duplicate')::boolean, false) THEN
    RETURN v_result;
  END IF;
  v_order_id := (v_result->>'id')::uuid;

  SELECT d.item_discount_paise, d.cart_discount_paise INTO v_item, v_cart FROM public.offer_discounts(p_items) d;
  v_discount := COALESCE(v_item, 0) + COALESCE(v_cart, 0);

  UPDATE public.orders
     SET discount_paise = LEAST(v_discount, subtotal_paise),
         total_paise = GREATEST(0, subtotal_paise - LEAST(v_discount, subtotal_paise)) + delivery_fee_paise
   WHERE id = v_order_id
   RETURNING total_paise INTO v_total;

  RETURN v_result || jsonb_build_object('total_paise', v_total, 'discount_paise', LEAST(v_discount, (v_result->>'subtotal_paise')::bigint));
END;
$function$;
