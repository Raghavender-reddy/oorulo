-- 1) The low-level order builders skip the delivery-area, device and hub checks and accept mixed carts.
--    Only create_order_v3/v4/v5 (which call them internally) may be used by the app.
REVOKE EXECUTE ON FUNCTION public.create_order_atomic(uuid,uuid,jsonb,payment_method,text,text,double precision,double precision,text,text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.create_order_atomic(uuid,uuid,jsonb,payment_method,text,text,double precision,double precision,text,text,uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.create_order_atomic_v2(uuid,uuid,payment_method,text,double precision,double precision,text,jsonb,text,text) FROM PUBLIC, anon, authenticated;

-- 2) Grocery orders are hub-only. A cart item tagged as another service (for example food) is rejected,
--    so grocery and restaurant items can never share one order.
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
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Cart cannot be empty' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_items) i
    WHERE COALESCE(NULLIF(i->>'service_slug', ''), 'grocery') <> 'grocery'
  ) THEN
    RAISE EXCEPTION 'Grocery and restaurant items must be ordered separately' USING ERRCODE = 'P0003';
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

-- 3) Expired-stock write-off only touches warehouses in the caller's own town (super admin: all).
CREATE OR REPLACE FUNCTION public.write_off_expired_stock(p_warehouse_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r RECORD;
  v_total INT;
  v_batches INT := 0;
  v_inv public.inventory%ROWTYPE;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER']) THEN
    RAISE EXCEPTION 'Unauthorized stock write-off' USING ERRCODE = '42501';
  END IF;

  FOR r IN
    SELECT b.warehouse_id, b.variant_id, SUM(b.remaining_qty) AS qty
    FROM public.inventory_batches b
    JOIN public.warehouses w ON w.id = b.warehouse_id
    WHERE b.remaining_qty > 0
      AND b.expiry_date IS NOT NULL
      AND b.expiry_date < (now() AT TIME ZONE 'Asia/Kolkata')::date
      AND (p_warehouse_id IS NULL OR b.warehouse_id = p_warehouse_id)
      AND (
        public.is_super_admin()
        OR w.town_id IN (SELECT ta.town_id FROM public.town_admins ta WHERE ta.user_id = auth.uid())
        OR w.town_id IN (SELECT ur.town_id FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.is_active)
      )
    GROUP BY b.warehouse_id, b.variant_id
  LOOP
    v_total := r.qty;

    UPDATE public.inventory_batches
    SET remaining_qty = 0
    WHERE warehouse_id = r.warehouse_id AND variant_id = r.variant_id
      AND remaining_qty > 0 AND expiry_date IS NOT NULL
      AND expiry_date < (now() AT TIME ZONE 'Asia/Kolkata')::date;

    SELECT * INTO v_inv FROM public.inventory
    WHERE warehouse_id = r.warehouse_id AND variant_id = r.variant_id
    FOR UPDATE;

    IF FOUND THEN
      UPDATE public.inventory
      SET expired_qty = expired_qty + v_total, updated_at = now()
      WHERE id = v_inv.id;

      INSERT INTO public.stock_movements (
        warehouse_id, variant_id, movement_type, qty_delta,
        previous_qty, new_qty, reason, updated_by
      )
      VALUES (
        r.warehouse_id, r.variant_id, 'EXPIRED', -v_total,
        v_inv.physical_qty, v_inv.physical_qty,
        'Expired stock written off from batches', auth.uid()
      );
    END IF;

    v_batches := v_batches + 1;
  END LOOP;

  RETURN v_batches;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.write_off_expired_stock(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.write_off_expired_stock(uuid) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.create_order_v5(uuid,payment_method,double precision,double precision,double precision,double precision,double precision,text,text,jsonb,text,text,uuid,text,text,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_order_v5(uuid,payment_method,double precision,double precision,double precision,double precision,double precision,text,text,jsonb,text,text,uuid,text,text,text,uuid) TO authenticated, service_role;
