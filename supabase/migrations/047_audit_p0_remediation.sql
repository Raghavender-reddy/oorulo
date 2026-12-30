-- ============================================================================
-- Migration 047: Phase 0 (P0 Stop-Ship) Audit Remediation
-- Covers:
--   1. Role/town isolation (has_role, has_exact_role, user_roles, admin_reset_password, RLS)
--   2. Closing unprotected SECURITY DEFINER RPCs (auto_assign_ready_legs, log_audit_event,
--      raise_ops_alert, cleanup_qa_simulation_data, legacy create_order_* v2/v3/v4,
--      get_pick_batches, get_expiring_batches, offer_discounts, validate_coupon_atomic)
--   3. Fixing order_ratings RLS bypass (wrong DROP POLICY name in 046)
--   4. Column-guard triggers & least-privilege policies (shops, listings, profiles,
--      delivery_partners, notifications, handover_records, support_*, delivery_runs/stops,
--      refunds, warehouses)
--   5. Auth hardening (handle_new_user ignores client role metadata; phone signup >= 8 chars
--      & generic error to stop USER_EXISTS enumeration)
--   6. Atomic payment webhook RPC (process_payment_webhook_atomic)
--   7. Door-payment, refund, coupon locking, offer stacking & partner-shop fixes
--   8. Stock/batch/cancel/delivery integrity (no double restore, consume on delivery,
--      batch decrement on DAMAGED/EXPIRED, capped expired write-off, receive_stock_with_supplier)
--   9. Food-safety dietary_type column on listings + feature-flagging unhardened verticals
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Role Helpers & Strict Town Isolation
-- ----------------------------------------------------------------------------

-- Town-scoped ADMIN must NOT satisfy p_role_code = 'SUPER_ADMIN'.
CREATE OR REPLACE FUNCTION public.has_role(p_role_code TEXT, p_town_id UUID DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_super_admin()
    OR (
      upper(p_role_code) <> 'SUPER_ADMIN'
      AND EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN public.roles r ON r.id = ur.role_id
        WHERE ur.user_id = auth.uid()
          AND ur.is_active = true
          AND r.code IN (p_role_code, 'SUPER_ADMIN', 'ADMIN')
          AND (
            (p_town_id IS NULL AND ur.town_id IS NULL)
            OR (p_town_id IS NOT NULL AND (ur.town_id IS NULL OR ur.town_id = p_town_id))
          )
      )
    )
    OR (p_town_id IS NOT NULL AND upper(p_role_code) <> 'SUPER_ADMIN' AND public.is_town_admin(p_town_id));
$$;

-- When p_town_id IS NOT NULL, staff must hold global (town_id IS NULL) OR matching town_id.
-- When p_town_id IS NULL, callers checking panel/list access can still use town-scoped roles,
-- while mutating RPCs pass the record's concrete town_id.
CREATE OR REPLACE FUNCTION public.has_exact_role(p_role_codes TEXT[], p_town_id UUID DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id = auth.uid()
        AND ur.is_active = true
        AND r.code = ANY(p_role_codes)
        AND (p_town_id IS NULL OR ur.town_id IS NULL OR ur.town_id = p_town_id)
    );
$$;

-- Strict helper for operations that require global scope (town_id IS NULL) or exact town scope.
CREATE OR REPLACE FUNCTION public.is_admin_for_town(p_town_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_super_admin()
    OR (
      p_town_id IS NOT NULL
      AND (
        public.is_town_admin(p_town_id)
        OR EXISTS (
          SELECT 1
          FROM public.user_roles ur
          JOIN public.roles r ON r.id = ur.role_id
          WHERE ur.user_id = auth.uid()
            AND ur.is_active = true
            AND r.code = 'ADMIN'
            AND (ur.town_id IS NULL OR ur.town_id = p_town_id)
        )
      )
    );
$$;

-- Fix user_roles policy so Town A ADMIN cannot grant/revoke roles in Town B.
DROP POLICY IF EXISTS "Admins manage user roles" ON public.user_roles;
CREATE POLICY "Admins manage user roles" ON public.user_roles
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (
      town_id IS NOT NULL
      AND public.is_admin_for_town(town_id)
      AND role_id NOT IN (SELECT id FROM public.roles WHERE code = 'SUPER_ADMIN')
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      town_id IS NOT NULL
      AND public.is_admin_for_town(town_id)
      AND role_id NOT IN (SELECT id FROM public.roles WHERE code = 'SUPER_ADMIN')
    )
  );

-- Fix order_ratings RLS bypass (046 dropped wrong name "order_ratings_insert_own";
-- actual policy from 010:867 is "Buyers insert own ratings").
DROP POLICY IF EXISTS "Buyers insert own ratings" ON public.order_ratings;
DROP POLICY IF EXISTS "order_ratings_insert_own" ON public.order_ratings;
DROP POLICY IF EXISTS "order_ratings_buyer_insert" ON public.order_ratings;
CREATE POLICY "order_ratings_buyer_insert" ON public.order_ratings
  FOR INSERT TO authenticated
  WITH CHECK (
    buyer_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_ratings.order_id
        AND o.buyer_id = auth.uid()
        AND o.status = 'DELIVERED'
    )
  );

-- Scope admin_reset_password to caller's authorized town (non-super-admins cannot reset other towns).
CREATE OR REPLACE FUNCTION public.admin_reset_password(p_user_id UUID, p_password TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_target_privileged BOOLEAN;
  v_target_town_ok BOOLEAN;
BEGIN
  IF NOT (public.is_super_admin() OR public.can_manage_rules()) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  IF p_password IS NULL OR length(p_password) < 8 THEN
    RAISE EXCEPTION 'Password must be at least 8 characters' USING ERRCODE = 'P0062';
  END IF;

  SELECT (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id = p_user_id
        AND ur.is_active = true
        AND r.code IN ('SUPER_ADMIN', 'ADMIN')
    )
    OR EXISTS (SELECT 1 FROM public.town_admins ta WHERE ta.user_id = p_user_id)
  ) INTO v_target_privileged;

  IF v_target_privileged AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only a super admin can reset an admin password' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_super_admin() THEN
    SELECT EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = p_user_id
        AND ur.is_active = true
        AND ur.town_id IS NOT NULL
        AND public.has_exact_role(ARRAY['ADMIN', 'OPERATIONS_MANAGER'], ur.town_id)
    )
    OR EXISTS (
      SELECT 1 FROM public.delivery_partners dp
      WHERE dp.user_id = p_user_id
        AND dp.town_id IS NOT NULL
        AND public.has_exact_role(ARRAY['ADMIN', 'OPERATIONS_MANAGER'], dp.town_id)
    )
    OR EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.owner_id = p_user_id
        AND public.has_exact_role(ARRAY['ADMIN', 'OPERATIONS_MANAGER'], s.town_id)
    ) INTO v_target_town_ok;

    IF NOT COALESCE(v_target_town_ok, false) THEN
      RAISE EXCEPTION 'You can only reset passwords for staff or partners in your own town' USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE auth.users
  SET encrypted_password = crypt(p_password, gen_salt('bf')),
      updated_at = now()
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account not found' USING ERRCODE = 'P0004';
  END IF;

  PERFORM public.log_audit_event('ADMIN_RESET_PASSWORD', 'user', p_user_id::text, NULL, '{}'::jsonb);
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Lock Down Unprotected SECURITY DEFINER RPCs
-- ----------------------------------------------------------------------------

-- log_audit_event: internal helper only (stops anon/authenticated audit forgery).
REVOKE ALL ON FUNCTION public.log_audit_event(TEXT, TEXT, TEXT, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.log_audit_event(TEXT, TEXT, TEXT, UUID, JSONB) TO service_role;

-- raise_ops_alert: add caller guard + revoke from PUBLIC/anon.
CREATE OR REPLACE FUNCTION public.raise_ops_alert(
  p_alert_type TEXT,
  p_severity TEXT,
  p_title TEXT,
  p_message TEXT,
  p_order_id UUID DEFAULT NULL,
  p_fulfillment_id UUID DEFAULT NULL,
  p_shop_id UUID DEFAULT NULL,
  p_town_id UUID DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF auth.uid() IS NOT NULL AND current_user NOT IN ('postgres', 'service_role') THEN
    IF NOT public.has_exact_role(
      ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'WAREHOUSE_MANAGER', 'PICKER_PACKER', 'DELIVERY_SUPERVISOR', 'DELIVERY_PARTNER', 'CUSTOMER_SUPPORT'],
      p_town_id
    ) THEN
      RAISE EXCEPTION 'Unauthorized alert creation' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.ops_alerts a
    WHERE a.status = 'OPEN'
      AND a.alert_type = p_alert_type
      AND a.order_id IS NOT DISTINCT FROM p_order_id
      AND a.fulfillment_id IS NOT DISTINCT FROM p_fulfillment_id
      AND a.created_at > now() - INTERVAL '10 minutes'
  ) THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.ops_alerts (
    town_id, alert_type, severity, title, message,
    order_id, fulfillment_id, shop_id, metadata
  )
  VALUES (
    p_town_id, p_alert_type, COALESCE(p_severity, 'MEDIUM'), p_title, p_message,
    p_order_id, p_fulfillment_id, p_shop_id, COALESCE(p_metadata, '{}'::jsonb)
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.raise_ops_alert(TEXT, TEXT, TEXT, TEXT, UUID, UUID, UUID, UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.raise_ops_alert(TEXT, TEXT, TEXT, TEXT, UUID, UUID, UUID, UUID, JSONB) TO authenticated, service_role;

-- auto_assign_ready_legs: close anon bypass, add SKIP LOCKED, PICKUP stop, town check, OUT_FOR_DELIVERY.
CREATE OR REPLACE FUNCTION public.auto_assign_ready_legs(p_town_id UUID DEFAULT NULL)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r RECORD;
  v_partner public.delivery_partners%ROWTYPE;
  v_run_id UUID;
  v_count INT := 0;
  v_hub RECORD;
BEGIN
  -- Only postgres/service_role (pg_cron) may run with auth.uid() IS NULL.
  IF auth.uid() IS NULL THEN
    IF current_user NOT IN ('postgres', 'service_role') THEN
      RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
    END IF;
  ELSIF NOT public.has_exact_role(
    ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'DELIVERY_SUPERVISOR'],
    p_town_id
  ) THEN
    RAISE EXCEPTION 'Unauthorized rider assignment' USING ERRCODE = '42501';
  END IF;

  FOR r IN
    SELECT f.*, o.town_id AS order_town_id, o.delivery_address, o.delivery_location, o.shop_id AS order_shop_id
    FROM public.order_fulfillments f
    JOIN public.orders o ON o.id = f.order_id
    WHERE f.fulfillment_status = 'READY_FOR_PICKUP'
      AND NOT EXISTS (
        SELECT 1 FROM public.delivery_run_fulfillments drf
        WHERE drf.fulfillment_id = f.id AND drf.is_active = true
      )
      AND (p_town_id IS NULL OR o.town_id = p_town_id)
    FOR UPDATE OF f SKIP LOCKED
  LOOP
    SELECT dp.* INTO v_partner
    FROM public.delivery_partners dp
    WHERE dp.is_active = true
      AND dp.is_available = true
      AND (r.order_town_id IS NULL OR dp.town_id = r.order_town_id)
      AND EXISTS (
        SELECT 1 FROM public.user_roles ur
        JOIN public.roles ro ON ro.id = ur.role_id
        WHERE ur.user_id = dp.user_id
          AND ur.is_active = true
          AND ro.code = 'DELIVERY_PARTNER'
      )
    ORDER BY (
      SELECT COUNT(*) FROM public.delivery_runs d2
      WHERE d2.delivery_partner_id = dp.id
        AND d2.status NOT IN ('COMPLETED', 'CANCELLED', 'FAILED')
    ) ASC, dp.last_seen_at DESC NULLS LAST
    LIMIT 1;

    CONTINUE WHEN NOT FOUND;

    SELECT d.id INTO v_run_id
    FROM public.delivery_runs d
    WHERE d.delivery_partner_id = v_partner.id
      AND d.town_id = r.order_town_id
      AND d.status IN ('ASSIGNED', 'ACCEPTED')
    ORDER BY d.created_at DESC
    LIMIT 1;

    IF v_run_id IS NULL THEN
      INSERT INTO public.delivery_runs (delivery_partner_id, town_id, run_mode, status)
      VALUES (v_partner.id, r.order_town_id, 'SEPARATE', 'ASSIGNED')
      RETURNING id INTO v_run_id;
    END IF;

    INSERT INTO public.delivery_run_fulfillments (run_id, fulfillment_id, is_active)
    VALUES (v_run_id, r.id, true);

    -- Add PICKUP stop from fulfillment shop (or order hub shop) if coordinates exist.
    SELECT s.name, s.address_line,
           ST_Y(s.location::geometry) AS lat, ST_X(s.location::geometry) AS lng
      INTO v_hub
      FROM public.shops s
     WHERE s.id = COALESCE(r.shop_id, r.order_shop_id)
     LIMIT 1;

    IF FOUND AND v_hub.lat IS NOT NULL AND v_hub.lng IS NOT NULL THEN
      INSERT INTO public.delivery_stops (run_id, fulfillment_id, stop_sequence, stop_type, label, address, lat, lng, status)
      VALUES (
        v_run_id, r.id,
        COALESCE((SELECT MAX(stop_sequence) FROM public.delivery_stops WHERE run_id = v_run_id), 0) + 1,
        'PICKUP', COALESCE(v_hub.name, 'Pickup'), COALESCE(v_hub.address_line, 'Store pickup'),
        v_hub.lat, v_hub.lng, 'PENDING'
      );
    END IF;

    INSERT INTO public.delivery_stops (run_id, fulfillment_id, stop_sequence, stop_type, label, address, lat, lng, status)
    SELECT
      v_run_id, r.id,
      COALESCE((SELECT MAX(stop_sequence) FROM public.delivery_stops WHERE run_id = v_run_id), 0) + 1,
      'DROP', 'Customer delivery', COALESCE(r.delivery_address, 'Delivery address'),
      ST_Y(r.delivery_location::geometry), ST_X(r.delivery_location::geometry), 'PENDING'
    WHERE r.delivery_location IS NOT NULL;

    UPDATE public.order_fulfillments
    SET fulfillment_status = 'OUT_FOR_DELIVERY', updated_at = now()
    WHERE id = r.id;

    PERFORM public.enqueue_notification(
      v_partner.user_id, 'New delivery assigned',
      'A ready order leg has been assigned to you.', 'DELIVERY_UPDATE', r.id::text
    );

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_assign_ready_legs(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_assign_ready_legs(UUID) TO authenticated, service_role;

-- cleanup_qa_simulation_data: service_role only + escape LIKE wildcards + enforce 'QA-' prefix.
CREATE OR REPLACE FUNCTION public.cleanup_qa_simulation_data(
  p_prefix TEXT DEFAULT 'QA-'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_prefix TEXT;
  v_like_pattern TEXT;
  v_deleted_listings INT := 0;
  v_deleted_products INT := 0;
  v_deleted_coupons INT := 0;
  v_deleted_tickets INT := 0;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Unauthorized QA cleanup' USING ERRCODE = '42501';
  END IF;

  v_clean_prefix := upper(trim(COALESCE(p_prefix, 'QA-')));
  IF v_clean_prefix NOT LIKE 'QA-%' OR length(v_clean_prefix) < 3 THEN
    RAISE EXCEPTION 'Unsafe QA cleanup prefix (must start with QA-)';
  END IF;
  v_like_pattern := replace(replace(replace(v_clean_prefix, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  DELETE FROM public.listings
  WHERE id IN (
    SELECT legacy_listing_id FROM public.products
    WHERE legacy_listing_id IS NOT NULL
      AND (name LIKE v_like_pattern ESCAPE '\' OR lower(slug) LIKE lower(v_like_pattern) ESCAPE '\')
  );
  GET DIAGNOSTICS v_deleted_listings = ROW_COUNT;

  DELETE FROM public.products
  WHERE name LIKE v_like_pattern ESCAPE '\' OR lower(slug) LIKE lower(v_like_pattern) ESCAPE '\';
  GET DIAGNOSTICS v_deleted_products = ROW_COUNT;

  DELETE FROM public.coupons WHERE code LIKE v_like_pattern ESCAPE '\';
  GET DIAGNOSTICS v_deleted_coupons = ROW_COUNT;

  DELETE FROM public.support_tickets WHERE subject LIKE v_like_pattern ESCAPE '\';
  GET DIAGNOSTICS v_deleted_tickets = ROW_COUNT;

  RETURN jsonb_build_object(
    'deleted_listings', v_deleted_listings,
    'deleted_products', v_deleted_products,
    'deleted_coupons', v_deleted_coupons,
    'deleted_tickets', v_deleted_tickets
  );
END;
$$;
REVOKE ALL ON FUNCTION public.cleanup_qa_simulation_data(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_qa_simulation_data(TEXT) TO service_role;

-- Revoke legacy create_order_* RPCs from authenticated so clients must call create_order_v5.
REVOKE ALL ON FUNCTION public.create_order_atomic_v2(
  UUID, UUID, public.payment_method, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, JSONB, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  -- Revoke v3/v4 dynamically by name to handle optional default param overloads cleanly
  EXECUTE (
    SELECT COALESCE(string_agg(
      format('REVOKE ALL ON FUNCTION %s.%I(%s) FROM PUBLIC, anon, authenticated;',
        n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)),
      E'\n'
    ), 'SELECT 1;')
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('create_order_v3', 'create_order_v4')
  );
END $$;

-- Protect batch/expiry read RPCs from anon/customers.
REVOKE ALL ON FUNCTION public.get_pick_batches(UUID, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_expiring_batches(INT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.offer_discounts(JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.validate_coupon_atomic(TEXT, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.validate_coupon_atomic(TEXT, BIGINT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_pick_batches(p_variant_id UUID, p_qty INT)
RETURNS TABLE (batch_id UUID, batch_number TEXT, expiry_date DATE, pick_qty INT, days_to_expiry INT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_rem INT := GREATEST(0, COALESCE(p_qty, 0));
  v_take INT;
  r RECORD;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER', 'PICKER_PACKER']) THEN
    RAISE EXCEPTION 'Unauthorized batch lookup' USING ERRCODE = '42501';
  END IF;

  FOR r IN
    SELECT b.id, b.batch_number, b.expiry_date, b.remaining_qty
    FROM public.inventory_batches b
    WHERE b.variant_id = p_variant_id
      AND b.remaining_qty > 0
      AND (b.expiry_date IS NULL OR b.expiry_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date)
    ORDER BY b.expiry_date ASC NULLS LAST, b.created_at ASC
  LOOP
    EXIT WHEN v_rem <= 0;
    v_take := LEAST(v_rem, r.remaining_qty);
    batch_id := r.id;
    batch_number := r.batch_number;
    expiry_date := r.expiry_date;
    pick_qty := v_take;
    days_to_expiry := CASE WHEN r.expiry_date IS NULL THEN NULL ELSE (r.expiry_date - (now() AT TIME ZONE 'Asia/Kolkata')::date) END;
    v_rem := v_rem - v_take;
    RETURN NEXT;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_expiring_batches(p_days INT DEFAULT 7, p_town_id UUID DEFAULT NULL)
RETURNS TABLE (
  batch_id UUID, warehouse_id UUID, warehouse_name TEXT, variant_id UUID,
  sku TEXT, product_name TEXT, batch_number TEXT, expiry_date DATE,
  remaining_qty INT, days_to_expiry INT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_exact_role(
    ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER', 'PICKER_PACKER'],
    p_town_id
  ) THEN
    RAISE EXCEPTION 'Unauthorized expiring batch lookup' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT b.id, b.warehouse_id, w.name, b.variant_id,
         pv.sku, p.name, b.batch_number, b.expiry_date, b.remaining_qty,
         (b.expiry_date - (now() AT TIME ZONE 'Asia/Kolkata')::date)::int
  FROM public.inventory_batches b
  JOIN public.warehouses w ON w.id = b.warehouse_id
  JOIN public.product_variants pv ON pv.id = b.variant_id
  JOIN public.products p ON p.id = pv.product_id
  WHERE b.remaining_qty > 0
    AND b.expiry_date IS NOT NULL
    AND b.expiry_date <= ((now() AT TIME ZONE 'Asia/Kolkata')::date + GREATEST(0, COALESCE(p_days, 7)))
    AND (p_town_id IS NULL OR w.town_id = p_town_id)
  ORDER BY b.expiry_date ASC;
END;
$$;

-- Tighten offer_discounts_for_town: require non-null town_id & available non-deleted listings.
CREATE OR REPLACE FUNCTION public.offer_discounts_for_town(p_items JSONB, p_town_id UUID)
RETURNS TABLE (item_discount_paise BIGINT, cart_discount_paise BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_item JSONB;
  v_listing RECORD;
  v_qty INT;
  v_unit BIGINT;
  v_best BIGINT;
  v_items BIGINT := 0;
  v_subtotal BIGINT := 0;
  v_cart BIGINT := 0;
  o RECORD;
BEGIN
  IF p_town_id IS NULL THEN
    item_discount_paise := 0;
    cart_discount_paise := 0;
    RETURN NEXT;
    RETURN;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) LOOP
    v_qty := COALESCE((v_item->>'qty')::int, 0);
    SELECT l.id, l.price_paise, lower(trim(l.category)) AS cat INTO v_listing
      FROM public.listings l
     WHERE l.id = (v_item->>'listing_id')::uuid
       AND l.town_id = p_town_id
       AND l.deleted_at IS NULL
       AND l.is_available = true;
    IF NOT FOUND OR v_qty <= 0 THEN CONTINUE; END IF;
    v_subtotal := v_subtotal + v_listing.price_paise * v_qty;

    v_best := 0;
    FOR o IN
      SELECT lo.kind, lo.value FROM public.live_offers(p_town_id) lo
      WHERE lo.kind IN ('PERCENT_OFF', 'AMOUNT_OFF')
        AND (v_listing.id = ANY(lo.listing_ids) OR v_listing.cat = ANY(lo.category_terms))
    LOOP
      v_unit := CASE o.kind
        WHEN 'PERCENT_OFF' THEN floor(v_listing.price_paise * LEAST(GREATEST(o.value, 0), 100) / 100.0)::bigint
        ELSE LEAST(GREATEST(o.value::bigint, 0), v_listing.price_paise) END;
      v_best := GREATEST(v_best, v_unit);
    END LOOP;
    v_items := v_items + v_best * v_qty;
  END LOOP;

  FOR o IN
    SELECT lo.kind, lo.value, lo.min_cart_paise FROM public.live_offers(p_town_id) lo
    WHERE lo.kind IN ('CART_PERCENT', 'CART_AMOUNT')
  LOOP
    IF (v_subtotal - v_items) >= o.min_cart_paise THEN
      v_cart := GREATEST(v_cart, CASE o.kind
        WHEN 'CART_PERCENT' THEN floor((v_subtotal - v_items) * LEAST(GREATEST(o.value, 0), 100) / 100.0)::bigint
        ELSE LEAST(GREATEST(o.value::bigint, 0), v_subtotal - v_items) END);
    END IF;
  END LOOP;

  item_discount_paise := v_items;
  cart_discount_paise := v_cart;
  RETURN NEXT;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Column-Guard Triggers & Least-Privilege Policies
-- ----------------------------------------------------------------------------

-- shops: prevent self-setting is_hub, is_verified, is_featured, owner_id, town_id, radius.
DROP POLICY IF EXISTS "shops_insert_owner" ON public.shops;
CREATE POLICY "shops_insert_owner" ON public.shops
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND COALESCE(is_hub, false) = false
    AND COALESCE(is_verified, false) = false
    AND COALESCE(is_featured, false) = false
  );

DROP POLICY IF EXISTS "shops_delete_owner_or_admin" ON public.shops;
CREATE POLICY "shops_delete_super_admin_only" ON public.shops
  FOR DELETE TO authenticated
  USING (public.is_super_admin());

CREATE OR REPLACE FUNCTION public.guard_shop_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role') OR public.is_super_admin() THEN
    RETURN NEW;
  END IF;
  IF NOT public.is_admin_for_town(OLD.town_id) THEN
    IF NEW.is_hub IS DISTINCT FROM OLD.is_hub
       OR NEW.is_verified IS DISTINCT FROM OLD.is_verified
       OR NEW.is_featured IS DISTINCT FROM OLD.is_featured
       OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
       OR NEW.town_id IS DISTINCT FROM OLD.town_id
       OR NEW.delivery_radius_meters IS DISTINCT FROM OLD.delivery_radius_meters THEN
      RAISE EXCEPTION 'Only an admin may modify verified, hub, ownership, town, or radius settings' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_guard_shop_privileged_columns ON public.shops;
CREATE TRIGGER trg_guard_shop_privileged_columns
  BEFORE UPDATE ON public.shops
  FOR EACH ROW EXECUTE FUNCTION public.guard_shop_privileged_columns();

-- listings: prevent non-admin partners from self-featuring or switching town_id.
CREATE OR REPLACE FUNCTION public.guard_listing_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role') OR public.is_super_admin() OR public.is_admin_for_town(OLD.town_id) THEN
    RETURN NEW;
  END IF;
  IF NEW.is_featured IS DISTINCT FROM OLD.is_featured
     OR NEW.town_id IS DISTINCT FROM OLD.town_id
     OR NEW.shop_id IS DISTINCT FROM OLD.shop_id THEN
    RAISE EXCEPTION 'Only an admin may change featured status, town, or shop ownership' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_guard_listing_privileged_columns ON public.listings;
CREATE TRIGGER trg_guard_listing_privileged_columns
  BEFORE UPDATE ON public.listings
  FOR EACH ROW EXECUTE FUNCTION public.guard_listing_privileged_columns();

-- profiles: prevent buyers from self-mutating profiles.role.
CREATE OR REPLACE FUNCTION public.guard_profile_role()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role') OR public.is_super_admin() THEN
    RETURN NEW;
  END IF;
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'You cannot change your account role' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_guard_profile_role ON public.profiles;
CREATE TRIGGER trg_guard_profile_role
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_role();

-- delivery_partners: blocked riders cannot self-unblock or move towns.
CREATE OR REPLACE FUNCTION public.guard_delivery_partner_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role')
     OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'DELIVERY_SUPERVISOR'], OLD.town_id) THEN
    RETURN NEW;
  END IF;
  IF NEW.is_active IS DISTINCT FROM OLD.is_active
     OR NEW.town_id IS DISTINCT FROM OLD.town_id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.blocked_at IS DISTINCT FROM OLD.blocked_at
     OR NEW.blocked_reason IS DISTINCT FROM OLD.blocked_reason THEN
    RAISE EXCEPTION 'Only a delivery supervisor or admin can change rider status or town' USING ERRCODE = '42501';
  END IF;
  IF NEW.is_available = true AND OLD.is_active = false THEN
    RAISE EXCEPTION 'Blocked rider cannot go online' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_guard_delivery_partner_columns ON public.delivery_partners;
CREATE TRIGGER trg_guard_delivery_partner_columns
  BEFORE UPDATE ON public.delivery_partners
  FOR EACH ROW EXECUTE FUNCTION public.guard_delivery_partner_columns();

-- notifications: buyers can only update is_read / read_at.
CREATE OR REPLACE FUNCTION public.guard_notification_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role') OR public.is_super_admin() THEN
    RETURN NEW;
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.body IS DISTINCT FROM OLD.body
     OR NEW.notification_type IS DISTINCT FROM OLD.notification_type
     OR NEW.reference_id IS DISTINCT FROM OLD.reference_id THEN
    RAISE EXCEPTION 'Notifications are read-only except read state' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_guard_notification_update ON public.notifications;
CREATE TRIGGER trg_guard_notification_update
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.guard_notification_update();

-- refunds: remove direct UPDATE policy so every approval/rejection runs through approve_refund_atomic.
DROP POLICY IF EXISTS "refunds_update_finance_only" ON public.refunds;

-- handover_records: replace FOR ALL with least-privilege policies.
DROP POLICY IF EXISTS "Warehouse staff manage handover records" ON public.handover_records;
DROP POLICY IF EXISTS "handover_select_scoped" ON public.handover_records;
DROP POLICY IF EXISTS "handover_insert_warehouse" ON public.handover_records;
CREATE POLICY "handover_select_scoped" ON public.handover_records
  FOR SELECT TO authenticated
  USING (
    handed_over_by = auth.uid()
    OR received_by = auth.uid()
    OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'WAREHOUSE_MANAGER', 'DELIVERY_SUPERVISOR'])
  );
CREATE POLICY "handover_insert_warehouse" ON public.handover_records
  FOR INSERT TO authenticated
  WITH CHECK (
    handed_over_by = auth.uid()
    AND public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'WAREHOUSE_MANAGER', 'PICKER_PACKER'])
  );

-- support_tickets / support_messages: replace FOR ALL so customers cannot self-resolve, delete, or spoof is_staff.
DROP POLICY IF EXISTS "Support tickets scoped access" ON public.support_tickets;
DROP POLICY IF EXISTS "support_tickets_select_scoped" ON public.support_tickets;
DROP POLICY IF EXISTS "support_tickets_insert_own" ON public.support_tickets;
DROP POLICY IF EXISTS "support_tickets_update_staff" ON public.support_tickets;
CREATE POLICY "support_tickets_select_scoped" ON public.support_tickets
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'CUSTOMER_SUPPORT', 'OPERATIONS_MANAGER', 'FINANCE_MANAGER'])
  );
CREATE POLICY "support_tickets_insert_own" ON public.support_tickets
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND status = 'OPEN');
CREATE POLICY "support_tickets_update_staff" ON public.support_tickets
  FOR UPDATE TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'CUSTOMER_SUPPORT', 'OPERATIONS_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'CUSTOMER_SUPPORT', 'OPERATIONS_MANAGER']));

DROP POLICY IF EXISTS "Support messages scoped access" ON public.support_messages;
DROP POLICY IF EXISTS "support_messages_select_scoped" ON public.support_messages;
DROP POLICY IF EXISTS "support_messages_insert_scoped" ON public.support_messages;
CREATE POLICY "support_messages_select_scoped" ON public.support_messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.support_tickets t
      WHERE t.id = support_messages.ticket_id
        AND (t.user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'CUSTOMER_SUPPORT', 'OPERATIONS_MANAGER', 'FINANCE_MANAGER']))
    )
  );
CREATE POLICY "support_messages_insert_scoped" ON public.support_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND (
      (is_staff = false AND EXISTS (SELECT 1 FROM public.support_tickets t WHERE t.id = support_messages.ticket_id AND t.user_id = auth.uid()))
      OR (is_staff = true AND public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'CUSTOMER_SUPPORT', 'OPERATIONS_MANAGER']))
    )
  );

-- delivery_runs / delivery_stops: prevent riders from deleting runs/stops or marking COMPLETED directly.
DROP POLICY IF EXISTS "Delivery runs scoped access" ON public.delivery_runs;
DROP POLICY IF EXISTS "delivery_runs_select_scoped" ON public.delivery_runs;
DROP POLICY IF EXISTS "delivery_runs_staff_write" ON public.delivery_runs;
DROP POLICY IF EXISTS "delivery_runs_rider_progress" ON public.delivery_runs;
CREATE POLICY "delivery_runs_select_scoped" ON public.delivery_runs
  FOR SELECT TO authenticated
  USING (
    public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'DELIVERY_SUPERVISOR'], town_id)
    OR EXISTS (SELECT 1 FROM public.delivery_partners dp WHERE dp.id = delivery_runs.delivery_partner_id AND dp.user_id = auth.uid())
  );
CREATE POLICY "delivery_runs_rider_progress" ON public.delivery_runs
  FOR UPDATE TO authenticated
  USING (
    status IN ('ASSIGNED', 'ACCEPTED', 'IN_TRANSIT')
    AND EXISTS (SELECT 1 FROM public.delivery_partners dp WHERE dp.id = delivery_runs.delivery_partner_id AND dp.user_id = auth.uid())
  )
  WITH CHECK (
    status IN ('ACCEPTED', 'IN_TRANSIT', 'FAILED')
    AND EXISTS (SELECT 1 FROM public.delivery_partners dp WHERE dp.id = delivery_runs.delivery_partner_id AND dp.user_id = auth.uid())
  );
CREATE POLICY "delivery_runs_staff_write" ON public.delivery_runs
  FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'DELIVERY_SUPERVISOR'], town_id))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'DELIVERY_SUPERVISOR'], town_id));

DROP POLICY IF EXISTS "Delivery stops scoped access" ON public.delivery_stops;
DROP POLICY IF EXISTS "delivery_stops_select_scoped" ON public.delivery_stops;
DROP POLICY IF EXISTS "delivery_stops_staff_write" ON public.delivery_stops;
CREATE POLICY "delivery_stops_select_scoped" ON public.delivery_stops
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.delivery_runs dr
      LEFT JOIN public.delivery_partners dp ON dp.id = dr.delivery_partner_id
      WHERE dr.id = delivery_stops.run_id
        AND (
          dp.user_id = auth.uid()
          OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'DELIVERY_SUPERVISOR'], dr.town_id)
        )
    )
  );
CREATE POLICY "delivery_stops_staff_write" ON public.delivery_stops
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.delivery_runs dr
      WHERE dr.id = delivery_stops.run_id
        AND public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'DELIVERY_SUPERVISOR'], dr.town_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.delivery_runs dr
      WHERE dr.id = delivery_stops.run_id
        AND public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'DELIVERY_SUPERVISOR'], dr.town_id)
    )
  );

-- warehouses: stop exposing exact warehouse addresses/GPS to anon.
REVOKE SELECT ON public.warehouses FROM anon;
DROP POLICY IF EXISTS "Staff read warehouses" ON public.warehouses;
DROP POLICY IF EXISTS "Authenticated read warehouses" ON public.warehouses;
CREATE POLICY "Authenticated read warehouses" ON public.warehouses
  FOR SELECT TO authenticated
  USING (
    public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'WAREHOUSE_MANAGER', 'INVENTORY_MANAGER', 'PICKER_PACKER', 'DELIVERY_SUPERVISOR', 'DELIVERY_PARTNER'], town_id)
  );

-- Scope town_waitlist reads to matching town_admins or SUPER_ADMIN.
DROP POLICY IF EXISTS town_waitlist_select_admin ON public.town_waitlist;
DROP POLICY IF EXISTS "town_admins_read_waitlist" ON public.town_waitlist;
CREATE POLICY "town_admins_read_waitlist" ON public.town_waitlist
  FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (town_id IS NOT NULL AND public.is_admin_for_town(town_id)));

-- ----------------------------------------------------------------------------
-- 4. Auth Hardening (No Self-Assigned SELLER, Stronger Phone Signup)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT;
  v_phone TEXT;
BEGIN
  v_full_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'Neighbour'
  );
  v_phone := COALESCE(
    NULLIF(trim(NEW.phone), ''),
    NULLIF(trim(NEW.raw_user_meta_data->>'phone'), '')
  );

  -- Always assign BUYER; privileged/seller roles are granted explicitly by admins only.
  INSERT INTO public.profiles (id, full_name, phone, role)
  VALUES (NEW.id, v_full_name, v_phone, 'BUYER')
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- Harden create_phone_user: >= 8 chars password and generic error (no USER_EXISTS enumeration).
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
  IF p_password IS NULL OR length(p_password) < 8 THEN
    RAISE EXCEPTION 'Password must be at least 8 characters' USING ERRCODE = 'P0062';
  END IF;
  v_email := v_digits || '@staff.manaoori.app';
  IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_email)
     OR EXISTS (SELECT 1 FROM public.profiles WHERE right(regexp_replace(COALESCE(phone, ''), '\D', '', 'g'), 10) = v_digits) THEN
    RAISE EXCEPTION 'Could not create account. Please sign in or contact support.' USING ERRCODE = 'P0063';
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
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', false),
          'email', now(), now(), now());

  INSERT INTO public.profiles (id, full_name, phone, role)
  VALUES (v_id, trim(p_name), v_digits, 'BUYER')
  ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, phone = EXCLUDED.phone;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_phone_user(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. Atomic Payment Webhook RPC (Fixes Check-Then-Insert Race)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.process_payment_webhook_atomic(
  p_provider TEXT,
  p_event_id TEXT,
  p_order_id UUID,
  p_status TEXT,
  p_amount_paise BIGINT,
  p_external_ref TEXT,
  p_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_inserted_id UUID;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;

  IF p_status IN ('CAPTURED', 'VERIFIED') THEN
    IF p_amount_paise IS NULL OR p_amount_paise <> v_order.total_paise THEN
      RAISE EXCEPTION 'Payment amount mismatch' USING ERRCODE = 'P0002';
    END IF;
    IF v_order.status = 'CANCELLED' OR v_order.payment_status = 'REFUNDED' THEN
      RAISE EXCEPTION 'Cannot mark cancelled or refunded order as PAID' USING ERRCODE = 'P0009';
    END IF;
  END IF;

  -- Claim idempotency key FIRST inside the same transaction so concurrent deliveries cannot double-post.
  INSERT INTO public.payment_webhook_events (provider, event_id, payload)
  VALUES (p_provider, p_event_id, COALESCE(p_payload, '{}'::jsonb))
  ON CONFLICT (provider, event_id) DO NOTHING
  RETURNING id INTO v_inserted_id;

  IF v_inserted_id IS NULL THEN
    RETURN jsonb_build_object('idempotent', true, 'eventId', p_event_id, 'orderId', p_order_id);
  END IF;

  IF p_status IN ('CAPTURED', 'VERIFIED') AND v_order.payment_status <> 'PAID' THEN
    UPDATE public.payments
       SET status = 'VERIFIED',
           external_ref = COALESCE(p_external_ref, p_event_id),
           updated_at = now()
     WHERE order_id = p_order_id
       AND status IN ('PENDING', 'INITIATED');

    UPDATE public.orders
       SET payment_status = 'PAID',
           updated_at = now()
     WHERE id = p_order_id;

    INSERT INTO public.payment_transactions (
      order_id, method, amount_paise, status, reference_note
    ) VALUES (
      p_order_id, 'GATEWAY', p_amount_paise, 'COMPLETED', COALESCE(p_external_ref, p_event_id)
    );
  ELSIF p_status = 'FAILED' THEN
    UPDATE public.payments
       SET status = 'FAILED',
           external_ref = COALESCE(p_external_ref, p_event_id),
           updated_at = now()
     WHERE order_id = p_order_id
       AND status IN ('PENDING', 'INITIATED');
  END IF;

  RETURN jsonb_build_object('processed', true, 'eventId', p_event_id, 'orderId', p_order_id);
END;
$$;
REVOKE ALL ON FUNCTION public.process_payment_webhook_atomic(TEXT, TEXT, UUID, TEXT, BIGINT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_payment_webhook_atomic(TEXT, TEXT, UUID, TEXT, BIGINT, TEXT, JSONB) TO service_role;

-- ----------------------------------------------------------------------------
-- 6. Order Transitions, Delivery Collection, Refunds, Coupons & Offer Stacking
-- ----------------------------------------------------------------------------

-- Remove duplicate stock restoration (trg_orders_sync_on_cancel is single source of truth),
-- tighten rider/picker authorization to town/assigned-run scope, and enforce tighter FSM.
CREATE OR REPLACE FUNCTION public.transition_order_status(
  p_order_id UUID,
  p_to_status public.order_status,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID;
  v_order RECORD;
  v_is_buyer BOOLEAN;
  v_is_seller BOOLEAN;
  v_is_admin BOOLEAN;
  v_is_ops_staff BOOLEAN;
  v_is_assigned_rider BOOLEAN;
  v_valid_fsm BOOLEAN := false;
  v_next_payment_status public.payment_status;
  v_updated_at TIMESTAMPTZ;
BEGIN
  v_actor_id := auth.uid();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT o.*, s.owner_id AS shop_owner_id
    INTO v_order
    FROM public.orders o
    JOIN public.shops s ON s.id = o.shop_id
   WHERE o.id = p_order_id
   FOR UPDATE OF o;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;

  v_is_buyer := (v_order.buyer_id = v_actor_id);
  v_is_seller := (v_order.shop_owner_id = v_actor_id);
  v_is_admin := public.is_admin_for_town(v_order.town_id);
  v_is_ops_staff := public.has_exact_role(
    ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'WAREHOUSE_MANAGER', 'DELIVERY_SUPERVISOR'],
    v_order.town_id
  );
  SELECT EXISTS (
    SELECT 1
    FROM public.order_fulfillments f
    JOIN public.delivery_run_fulfillments drf ON drf.fulfillment_id = f.id AND drf.is_active = true
    JOIN public.delivery_runs dr ON dr.id = drf.run_id
    JOIN public.delivery_partners dp ON dp.id = dr.delivery_partner_id
    WHERE f.order_id = p_order_id AND dp.user_id = v_actor_id
  ) INTO v_is_assigned_rider;

  IF NOT (v_is_buyer OR v_is_seller OR v_is_admin OR v_is_ops_staff OR v_is_assigned_rider) THEN
    RAISE EXCEPTION 'You are not authorized to update this order' USING ERRCODE = '42501';
  END IF;

  v_valid_fsm := CASE v_order.status
    WHEN 'PENDING' THEN p_to_status IN ('CONFIRMED', 'CANCELLED')
    WHEN 'CONFIRMED' THEN p_to_status IN ('PREPARING', 'CANCELLED')
    WHEN 'PREPARING' THEN p_to_status IN ('OUT_FOR_DELIVERY', 'CANCELLED')
    WHEN 'OUT_FOR_DELIVERY' THEN p_to_status IN ('DELIVERED', 'CANCELLED')
    WHEN 'DELIVERED' THEN false
    WHEN 'CANCELLED' THEN false
  END;

  IF NOT v_valid_fsm THEN
    RAISE EXCEPTION 'Illegal order status transition from % to %', v_order.status, p_to_status
      USING ERRCODE = 'P0004';
  END IF;

  IF NOT (v_is_seller OR v_is_admin OR v_is_ops_staff OR v_is_assigned_rider) THEN
    IF NOT (v_order.status = 'PENDING' AND p_to_status = 'CANCELLED') THEN
      RAISE EXCEPTION 'Customers may only cancel orders while PENDING' USING ERRCODE = 'P0004';
    END IF;
  END IF;

  IF v_is_assigned_rider AND NOT (v_is_admin OR v_is_ops_staff) THEN
    IF NOT (
      (v_order.status = 'PREPARING' AND p_to_status = 'OUT_FOR_DELIVERY')
      OR (v_order.status = 'OUT_FOR_DELIVERY' AND p_to_status = 'DELIVERED')
    ) THEN
      RAISE EXCEPTION 'Riders may only mark assigned orders OUT_FOR_DELIVERY or DELIVERED' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_to_status = 'CANCELLED' AND v_order.status = 'OUT_FOR_DELIVERY' AND NOT (v_is_admin OR v_is_ops_staff) THEN
    RAISE EXCEPTION 'Only an admin or operations supervisor can cancel an order out for delivery' USING ERRCODE = '42501';
  END IF;

  v_next_payment_status := v_order.payment_status;

  IF p_to_status = 'CANCELLED' THEN
    -- Stock restoration happens ONCE inside trg_orders_sync_on_cancel (no double restore here!).
    IF v_order.payment_status = 'PAID' THEN
      v_next_payment_status := 'REFUNDED';
    END IF;
  ELSIF p_to_status = 'CONFIRMED' THEN
    UPDATE public.order_fulfillments
       SET fulfillment_status = 'CONFIRMED', updated_at = now()
     WHERE order_id = p_order_id AND fulfillment_status = 'PENDING';
  ELSIF p_to_status = 'PREPARING' THEN
    UPDATE public.order_fulfillments
       SET fulfillment_status = 'PICKING', updated_at = now()
     WHERE order_id = p_order_id AND fulfillment_status IN ('PENDING', 'CONFIRMED');
  ELSIF p_to_status = 'OUT_FOR_DELIVERY' THEN
    UPDATE public.order_fulfillments
       SET fulfillment_status = 'OUT_FOR_DELIVERY', updated_at = now()
     WHERE order_id = p_order_id AND fulfillment_status IN ('PENDING', 'CONFIRMED', 'PICKING', 'PACKED', 'READY_FOR_PICKUP');
  ELSIF p_to_status = 'DELIVERED' THEN
    UPDATE public.order_fulfillments
       SET fulfillment_status = 'DELIVERED', updated_at = now()
     WHERE order_id = p_order_id AND fulfillment_status <> 'CANCELLED';
  END IF;

  UPDATE public.orders
     SET status = p_to_status,
         payment_status = v_next_payment_status,
         updated_at = now()
   WHERE id = p_order_id
   RETURNING updated_at INTO v_updated_at;

  INSERT INTO public.order_status_history (order_id, from_status, to_status, changed_by, reason)
  VALUES (p_order_id, v_order.status, p_to_status, v_actor_id, NULLIF(trim(COALESCE(p_reason, '')), ''));

  RETURN jsonb_build_object(
    'order_id', p_order_id,
    'status', p_to_status,
    'payment_status', v_next_payment_status,
    'updated_at', v_updated_at
  );
END;
$$;

-- Scope transition_fulfillment_leg to town staff (not global picker) + record order_status_history.
CREATE OR REPLACE FUNCTION public.transition_fulfillment_leg(
  p_fulfillment_id UUID,
  p_to_status TEXT,
  p_reason TEXT DEFAULT NULL
)
RETURNS public.order_fulfillments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_leg public.order_fulfillments%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_is_owner BOOLEAN := false;
  v_is_staff BOOLEAN := false;
  v_is_rider BOOLEAN := false;
  v_valid BOOLEAN := false;
  v_all_delivered BOOLEAN;
  v_any_active BOOLEAN;
  v_next_order_status public.order_status := NULL;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_leg FROM public.order_fulfillments WHERE id = p_fulfillment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fulfillment leg not found' USING ERRCODE = 'P0004';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_leg.order_id FOR UPDATE;

  IF v_leg.shop_id IS NOT NULL THEN
    SELECT EXISTS(SELECT 1 FROM public.shops WHERE id = v_leg.shop_id AND owner_id = auth.uid()) INTO v_is_owner;
  END IF;

  v_is_staff := public.has_exact_role(
    ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'WAREHOUSE_MANAGER', 'PICKER_PACKER', 'DELIVERY_SUPERVISOR'],
    v_order.town_id
  );
  SELECT EXISTS(
    SELECT 1 FROM public.delivery_run_fulfillments drf
    JOIN public.delivery_runs dr ON dr.id = drf.run_id
    JOIN public.delivery_partners dp ON dp.id = dr.delivery_partner_id
    WHERE drf.fulfillment_id = p_fulfillment_id AND drf.is_active = true AND dp.user_id = auth.uid()
  ) INTO v_is_rider;

  IF NOT (v_is_owner OR v_is_staff OR v_is_rider) THEN
    RAISE EXCEPTION 'Unauthorized fulfillment leg transition' USING ERRCODE = '42501';
  END IF;

  IF v_leg.leg_type = 'RESTAURANT_FOOD' AND v_is_owner AND NOT v_is_staff AND NOT v_is_rider THEN
    v_valid := CASE v_leg.fulfillment_status
      WHEN 'PENDING' THEN p_to_status IN ('CONFIRMED', 'REJECTED')
      WHEN 'CONFIRMED' THEN p_to_status IN ('PREPARING', 'CANCELLED')
      WHEN 'PREPARING' THEN p_to_status IN ('READY_FOR_PICKUP')
      ELSE false
    END;
  ELSE
    v_valid := CASE v_leg.fulfillment_status
      WHEN 'PENDING' THEN p_to_status IN ('CONFIRMED', 'REJECTED', 'CANCELLED')
      WHEN 'CONFIRMED' THEN p_to_status IN ('PICKING', 'PREPARING', 'CANCELLED')
      WHEN 'PICKING' THEN p_to_status IN ('PACKED', 'CANCELLED')
      WHEN 'PREPARING' THEN p_to_status IN ('READY_FOR_PICKUP', 'CANCELLED')
      WHEN 'PACKED' THEN p_to_status IN ('READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'CANCELLED')
      WHEN 'READY_FOR_PICKUP' THEN p_to_status IN ('OUT_FOR_DELIVERY', 'CANCELLED')
      WHEN 'OUT_FOR_DELIVERY' THEN p_to_status IN ('DELIVERED', 'FAILED')
      ELSE false
    END;
  END IF;

  IF NOT v_valid THEN
    RAISE EXCEPTION 'Invalid fulfillment leg transition from % to %', v_leg.fulfillment_status, p_to_status
      USING ERRCODE = 'P0004';
  END IF;

  UPDATE public.order_fulfillments
  SET fulfillment_status = p_to_status,
      rejection_reason = CASE WHEN p_to_status IN ('REJECTED', 'FAILED', 'CANCELLED') THEN NULLIF(trim(COALESCE(p_reason, '')), '') ELSE rejection_reason END,
      updated_at = now()
  WHERE id = p_fulfillment_id
  RETURNING * INTO v_leg;

  SELECT NOT EXISTS (
    SELECT 1 FROM public.order_fulfillments
    WHERE order_id = v_leg.order_id AND fulfillment_status NOT IN ('DELIVERED', 'CANCELLED', 'REJECTED')
  ) INTO v_all_delivered;

  SELECT EXISTS (
    SELECT 1 FROM public.order_fulfillments
    WHERE order_id = v_leg.order_id AND fulfillment_status = 'OUT_FOR_DELIVERY'
  ) INTO v_any_active;

  IF v_all_delivered AND EXISTS (SELECT 1 FROM public.order_fulfillments WHERE order_id = v_leg.order_id AND fulfillment_status = 'DELIVERED') THEN
    v_next_order_status := 'DELIVERED';
  ELSIF v_any_active THEN
    v_next_order_status := 'OUT_FOR_DELIVERY';
  ELSIF p_to_status IN ('PICKING', 'PREPARING', 'PACKED', 'READY_FOR_PICKUP') AND v_order.status IN ('PENDING', 'CONFIRMED') THEN
    v_next_order_status := 'PREPARING';
  ELSIF p_to_status = 'CONFIRMED' AND v_order.status = 'PENDING' THEN
    v_next_order_status := 'CONFIRMED';
  END IF;

  IF v_next_order_status IS NOT NULL AND v_next_order_status IS DISTINCT FROM v_order.status THEN
    UPDATE public.orders SET status = v_next_order_status, updated_at = now() WHERE id = v_leg.order_id;
    INSERT INTO public.order_status_history (order_id, from_status, to_status, changed_by, reason)
    VALUES (v_leg.order_id, v_order.status, v_next_order_status, auth.uid(), NULLIF(trim(COALESCE(p_reason, '')), ''));
  END IF;

  RETURN v_leg;
END;
$$;

-- Fix complete_delivery_run_atomic: enforce drf.is_active = true!
CREATE OR REPLACE FUNCTION public.complete_delivery_run_atomic(
  p_run_id UUID,
  p_pod_note TEXT DEFAULT 'Delivered with customer confirmation'
)
RETURNS public.delivery_runs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_run public.delivery_runs%ROWTYPE;
  v_partner_user_id UUID;
  v_order_rec RECORD;
BEGIN
  SELECT * INTO v_run FROM public.delivery_runs WHERE id = p_run_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery run not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT user_id INTO v_partner_user_id FROM public.delivery_partners WHERE id = v_run.delivery_partner_id;

  IF NOT (
    v_partner_user_id = auth.uid()
    OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'DELIVERY_SUPERVISOR', 'OPERATIONS_MANAGER'], v_run.town_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized delivery run completion' USING ERRCODE = '42501';
  END IF;

  IF v_run.status IN ('CANCELLED', 'FAILED') THEN
    RAISE EXCEPTION 'Cannot complete a % delivery run', v_run.status;
  END IF;

  UPDATE public.delivery_stops
  SET status = 'COMPLETED', completed_at = COALESCE(completed_at, now())
  WHERE run_id = p_run_id AND status <> 'SKIPPED';

  UPDATE public.delivery_runs
  SET status = 'COMPLETED',
      completed_at = COALESCE(completed_at, now()),
      updated_at = now()
  WHERE id = p_run_id
  RETURNING * INTO v_run;

  UPDATE public.order_fulfillments f
  SET fulfillment_status = 'DELIVERED', updated_at = now()
  FROM public.delivery_run_fulfillments drf
  WHERE drf.run_id = p_run_id
    AND drf.is_active = true
    AND drf.fulfillment_id = f.id
    AND f.fulfillment_status <> 'CANCELLED';

  FOR v_order_rec IN
    SELECT DISTINCT o.id, o.status
    FROM public.delivery_run_fulfillments drf
    JOIN public.order_fulfillments f ON f.id = drf.fulfillment_id
    JOIN public.orders o ON o.id = f.order_id
    WHERE drf.run_id = p_run_id
      AND drf.is_active = true
      AND o.status NOT IN ('DELIVERED', 'CANCELLED')
  LOOP
    PERFORM public.transition_order_status(v_order_rec.id, 'DELIVERED', p_pod_note);
  END LOOP;

  PERFORM public.log_audit_event(
    'DELIVERY_RUN_COMPLETED', 'delivery_run', p_run_id::text, v_run.town_id,
    jsonb_build_object('pod_note', p_pod_note)
  );

  RETURN v_run;
END;
$$;

-- Fix confirm_delivery_collection: handle PREPAID without violating CHECK constraint,
-- require exact order total on COD_CASH / UPI_DOOR (unless secondary leg already paid).
CREATE OR REPLACE FUNCTION public.confirm_delivery_collection(
  p_fulfillment_id UUID,
  p_collected_method TEXT,
  p_collected_paise BIGINT,
  p_notes TEXT DEFAULT NULL
)
RETURNS public.order_fulfillments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_leg public.order_fulfillments%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_partner_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_collected_method NOT IN ('COD_CASH', 'UPI_DOOR', 'PREPAID') THEN
    RAISE EXCEPTION 'Invalid collection method' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_leg FROM public.order_fulfillments WHERE id = p_fulfillment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fulfillment leg not found' USING ERRCODE = 'P0004';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_leg.order_id FOR UPDATE;
  IF v_order.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'Cannot collect payment on a cancelled order' USING ERRCODE = 'P0009';
  END IF;

  IF p_collected_method = 'PREPAID' THEN
    IF v_order.payment_status <> 'PAID' THEN
      RAISE EXCEPTION 'Order is not prepaid yet — collect Cash or UPI at the door' USING ERRCODE = 'P0002';
    END IF;
    v_leg := public.transition_fulfillment_leg(p_fulfillment_id, 'DELIVERED', p_notes);
    UPDATE public.order_fulfillments
       SET collected_method = 'PREPAID',
           collected_paise = 0,
           collected_at = now(),
           collected_by = auth.uid()
     WHERE id = p_fulfillment_id
     RETURNING * INTO v_leg;
    RETURN v_leg;
  END IF;

  IF v_order.payment_status <> 'PAID' THEN
    IF COALESCE(p_collected_paise, 0) <> v_order.total_paise THEN
      RAISE EXCEPTION 'Collected amount (Rs %) must equal order total (Rs %)',
        round(COALESCE(p_collected_paise, 0) / 100.0, 2), round(v_order.total_paise / 100.0, 2)
        USING ERRCODE = 'P0002';
    END IF;
  END IF;

  v_leg := public.transition_fulfillment_leg(p_fulfillment_id, 'DELIVERED', p_notes);

  UPDATE public.order_fulfillments
     SET collected_method = p_collected_method,
         collected_paise = GREATEST(0, COALESCE(p_collected_paise, 0)),
         collected_at = now(),
         collected_by = auth.uid()
   WHERE id = p_fulfillment_id
   RETURNING * INTO v_leg;

  IF v_order.payment_status <> 'PAID' THEN
    INSERT INTO public.payment_transactions (
      order_id, fulfillment_id, method, amount_paise, status, collected_by, reference_note
    ) VALUES (
      v_leg.order_id, p_fulfillment_id, p_collected_method, p_collected_paise,
      'COMPLETED', auth.uid(), NULLIF(trim(COALESCE(p_notes, '')), '')
    );

    UPDATE public.payments
       SET status = CASE WHEN p_collected_method = 'COD_CASH' THEN 'COD_COLLECTED' ELSE 'VERIFIED' END,
           external_ref = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), external_ref),
           updated_at = now()
     WHERE order_id = v_leg.order_id
       AND status IN ('PENDING', 'INITIATED');

    UPDATE public.orders
       SET payment_status = 'PAID', updated_at = now()
     WHERE id = v_leg.order_id;

    IF p_collected_method = 'COD_CASH' THEN
      SELECT id INTO v_partner_id FROM public.delivery_partners WHERE user_id = auth.uid() LIMIT 1;
      IF v_partner_id IS NOT NULL THEN
        INSERT INTO public.rider_cash_settlements (delivery_partner_id, expected_cash_paise)
        VALUES (v_partner_id, p_collected_paise)
        ON CONFLICT (delivery_partner_id, settlement_date) DO UPDATE
        SET expected_cash_paise = public.rider_cash_settlements.expected_cash_paise + EXCLUDED.expected_cash_paise;
      END IF;
    END IF;
  END IF;

  RETURN v_leg;
END;
$$;

-- Fix rider_confirm_payment: enforce exact amount & mandatory UTR/ref for UPI_DOOR.
CREATE OR REPLACE FUNCTION public.rider_confirm_payment(
  p_order_id UUID,
  p_method TEXT,
  p_amount_paise BIGINT,
  p_note TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_leg RECORD;
  v_run_id UUID;
  v_first BOOLEAN := true;
BEGIN
  IF p_method NOT IN ('COD_CASH', 'UPI_DOOR') THEN
    RAISE EXCEPTION 'Choose cash or UPI' USING ERRCODE = 'P0002';
  END IF;
  IF p_method = 'UPI_DOOR' AND length(trim(COALESCE(p_note, ''))) < 4 THEN
    RAISE EXCEPTION 'Enter the UPI reference / last 4 digits of the UTR' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;
  IF v_order.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'This order is cancelled' USING ERRCODE = 'P0009';
  END IF;
  IF v_order.payment_status <> 'PAID' AND COALESCE(p_amount_paise, 0) <> v_order.total_paise THEN
    RAISE EXCEPTION 'Collected amount (Rs %) must equal order total (Rs %)',
      round(COALESCE(p_amount_paise, 0) / 100.0, 2), round(v_order.total_paise / 100.0, 2)
      USING ERRCODE = 'P0002';
  END IF;

  FOR v_leg IN
    SELECT f.id AS fid, drf.run_id AS rid
    FROM public.order_fulfillments f
    JOIN public.delivery_run_fulfillments drf ON drf.fulfillment_id = f.id AND drf.is_active
    JOIN public.delivery_runs r ON r.id = drf.run_id
    JOIN public.delivery_partners dp ON dp.id = r.delivery_partner_id
    WHERE f.order_id = p_order_id
      AND dp.user_id = auth.uid()
      AND f.fulfillment_status = 'OUT_FOR_DELIVERY'
  LOOP
    v_run_id := v_leg.rid;
    IF v_first AND v_order.payment_status <> 'PAID' THEN
      PERFORM public.confirm_delivery_collection(v_leg.fid, p_method, p_amount_paise, p_note);
    ELSE
      PERFORM public.confirm_delivery_collection(v_leg.fid, 'PREPAID', 0, p_note);
    END IF;
    v_first := false;
  END LOOP;

  IF v_run_id IS NULL THEN
    RAISE EXCEPTION 'This order is not on your run' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.delivery_run_fulfillments drf
    JOIN public.order_fulfillments f ON f.id = drf.fulfillment_id
    WHERE drf.run_id = v_run_id AND drf.is_active
      AND f.fulfillment_status NOT IN ('DELIVERED', 'CANCELLED', 'REJECTED', 'FAILED')
  ) THEN
    UPDATE public.delivery_stops SET status = 'COMPLETED', completed_at = COALESCE(completed_at, now())
    WHERE run_id = v_run_id AND status <> 'SKIPPED';
    UPDATE public.delivery_runs
    SET status = 'COMPLETED', completed_at = now(), updated_at = now()
    WHERE id = v_run_id;
  END IF;

  RETURN true;
END;
$$;

-- Refunds: cumulative check across ALL payment methods + lock orders row.
CREATE OR REPLACE FUNCTION public.validate_refund_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_existing BIGINT := 0;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = NEW.order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found for refund request';
  END IF;

  IF v_order.payment_status <> 'PAID' THEN
    RAISE EXCEPTION 'Cannot request refund for an unpaid order' USING ERRCODE = 'P0008';
  END IF;

  SELECT COALESCE(SUM(amount_paise), 0) INTO v_existing
  FROM public.refunds
  WHERE order_id = NEW.order_id
    AND status IN ('REQUESTED', 'APPROVED', 'PROCESSED');

  IF v_existing + NEW.amount_paise > v_order.total_paise THEN
    RAISE EXCEPTION 'Total refunds cannot exceed order total' USING ERRCODE = 'P0063';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_refund_atomic(
  p_refund_id UUID,
  p_decision TEXT
)
RETURNS public.refunds
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_refund public.refunds%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_processed_sum BIGINT := 0;
BEGIN
  IF p_decision NOT IN ('APPROVED', 'REJECTED', 'PROCESSED') THEN
    RAISE EXCEPTION 'Invalid refund decision';
  END IF;

  SELECT * INTO v_refund FROM public.refunds WHERE id = p_refund_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Refund not found';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_refund.order_id FOR UPDATE;

  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'FINANCE_MANAGER'], v_order.town_id) THEN
    RAISE EXCEPTION 'Only Finance Manager or Super Admin may decide refunds' USING ERRCODE = '42501';
  END IF;

  IF p_decision IN ('APPROVED', 'REJECTED') AND v_refund.status <> 'REQUESTED' THEN
    RAISE EXCEPTION 'Only REQUESTED refunds can be %', p_decision USING ERRCODE = 'P0009';
  END IF;
  IF p_decision = 'PROCESSED' AND v_refund.status <> 'APPROVED' THEN
    RAISE EXCEPTION 'Only APPROVED refunds can be marked PROCESSED' USING ERRCODE = 'P0009';
  END IF;

  IF v_refund.requested_by = auth.uid() AND p_decision IN ('APPROVED', 'PROCESSED') THEN
    RAISE EXCEPTION 'Separation of duties violation: requester cannot approve their own refund' USING ERRCODE = '42501';
  END IF;

  UPDATE public.refunds
     SET status = p_decision,
         approved_by = auth.uid(),
         updated_at = now()
   WHERE id = p_refund_id
   RETURNING * INTO v_refund;

  IF p_decision = 'PROCESSED' THEN
    SELECT COALESCE(SUM(amount_paise), 0) INTO v_processed_sum
    FROM public.refunds
    WHERE order_id = v_order.id AND status = 'PROCESSED';

    IF v_processed_sum >= v_order.total_paise THEN
      UPDATE public.orders SET payment_status = 'REFUNDED', updated_at = now() WHERE id = v_order.id;
      UPDATE public.payments SET status = 'REFUNDED', updated_at = now() WHERE order_id = v_order.id;
    END IF;
  END IF;

  PERFORM public.log_audit_event(
    'REFUND_' || p_decision, 'refund', p_refund_id::text, v_order.town_id,
    jsonb_build_object('amount_paise', v_refund.amount_paise)
  );

  RETURN v_refund;
END;
$$;

-- Fix admin_resolve_ticket: lock order row, check PAID, pass town_id to audit log.
CREATE OR REPLACE FUNCTION public.admin_resolve_ticket(p_ticket_id UUID, p_note TEXT, p_refund_paise BIGINT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_ticket public.support_tickets%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_refunded BIGINT;
BEGIN
  IF NOT public.can_manage_orders() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_note IS NULL OR trim(p_note) = '' THEN
    RAISE EXCEPTION 'Write a short note for the customer' USING ERRCODE = 'P0060';
  END IF;
  SELECT * INTO v_ticket FROM public.support_tickets WHERE id = p_ticket_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Problem not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_ticket.status IN ('RESOLVED', 'CLOSED') THEN
    RAISE EXCEPTION 'This problem is already closed' USING ERRCODE = 'P0061';
  END IF;

  IF p_refund_paise IS NOT NULL AND p_refund_paise > 0 THEN
    IF v_ticket.order_id IS NULL THEN
      RAISE EXCEPTION 'This problem has no order to refund' USING ERRCODE = 'P0062';
    END IF;
    SELECT * INTO v_order FROM public.orders WHERE id = v_ticket.order_id FOR UPDATE;
    IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'FINANCE_MANAGER'], v_order.town_id) THEN
      RAISE EXCEPTION 'Only finance or admin can approve refunds' USING ERRCODE = '42501';
    END IF;
    IF v_order.payment_status <> 'PAID' THEN
      RAISE EXCEPTION 'Cannot refund an unpaid order' USING ERRCODE = 'P0008';
    END IF;
    SELECT COALESCE(SUM(amount_paise), 0) INTO v_refunded FROM public.refunds
     WHERE order_id = v_ticket.order_id AND status IN ('REQUESTED', 'APPROVED', 'PROCESSED');
    IF p_refund_paise + v_refunded > v_order.total_paise THEN
      RAISE EXCEPTION 'REFUND_TOO_HIGH: refunds cannot be more than the order total' USING ERRCODE = 'P0063';
    END IF;
    INSERT INTO public.refunds (order_id, requested_by, approved_by, amount_paise, reason, status)
    VALUES (v_ticket.order_id, v_ticket.user_id, auth.uid(), p_refund_paise, trim(p_note), 'APPROVED');
  END IF;

  INSERT INTO public.support_messages (ticket_id, sender_id, is_staff, body)
  VALUES (p_ticket_id, auth.uid(), true, trim(p_note));
  UPDATE public.support_tickets SET status = 'RESOLVED', updated_at = now() WHERE id = p_ticket_id;

  BEGIN
    PERFORM public.enqueue_notification(v_ticket.user_id, 'Your problem is sorted',
      trim(p_note), 'SUPPORT', v_ticket.ticket_number);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  PERFORM public.log_audit_event('RESOLVE_TICKET', 'support_ticket', p_ticket_id::text, v_order.town_id,
    jsonb_build_object('refund_paise', p_refund_paise));
END;
$$;

-- Fix mark_item_missing: cap refund at paid amount minus prior refunds, restore stock, sync payments.
CREATE OR REPLACE FUNCTION public.mark_item_missing(p_order_id UUID, p_item_id UUID, p_note TEXT DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_item public.order_items%ROWTYPE;
  v_existing_refunds BIGINT := 0;
  v_refund_amt BIGINT := 0;
  v_res_id UUID;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'WAREHOUSE_MANAGER'], v_order.town_id) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF v_order.status IN ('DELIVERED', 'CANCELLED') THEN
    RAISE EXCEPTION 'This order is already closed' USING ERRCODE = 'P0013';
  END IF;

  UPDATE public.order_items
  SET is_removed = true
  WHERE id = p_item_id AND order_id = p_order_id AND is_removed = false
  RETURNING * INTO v_item;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- Restore stock for removed item
  IF v_item.variant_id IS NULL AND v_item.listing_type = 'PRODUCT' THEN
    UPDATE public.listings
       SET stock_qty = stock_qty + v_item.qty,
           is_available = true
     WHERE id = v_item.listing_id;
  ELSIF v_item.variant_id IS NOT NULL THEN
    FOR v_res_id IN
      SELECT id FROM public.inventory_reservations
      WHERE order_id = p_order_id AND variant_id = v_item.variant_id AND status = 'ACTIVE'
      LIMIT 1 FOR UPDATE
    LOOP
      PERFORM public.release_stock_reservation_atomic(v_res_id);
    END LOOP;
  END IF;

  PERFORM public.recalculate_order_totals(p_order_id);

  -- Keep unpaid payment row in sync with updated order total
  UPDATE public.payments p
     SET amount_paise = o.total_paise, updated_at = now()
    FROM public.orders o
   WHERE p.order_id = o.id AND o.id = p_order_id AND p.status IN ('PENDING', 'INITIATED');

  IF v_order.payment_status = 'PAID' AND v_item.line_total_paise > 0 THEN
    SELECT COALESCE(SUM(amount_paise), 0) INTO v_existing_refunds
    FROM public.refunds
    WHERE order_id = p_order_id AND status IN ('REQUESTED', 'APPROVED', 'PROCESSED');
    v_refund_amt := LEAST(v_item.line_total_paise, GREATEST(0, v_order.total_paise - v_existing_refunds));
    IF v_refund_amt > 0 THEN
      INSERT INTO public.refunds (order_id, requested_by, amount_paise, reason)
      VALUES (p_order_id, auth.uid(), v_refund_amt,
              'Item not available: ' || v_item.title_snapshot);
    END IF;
  END IF;

  PERFORM public.enqueue_notification(
    v_order.buyer_id, 'An item is not available',
    v_item.title_snapshot || ' could not be packed and was removed from order ' || v_order.order_number
      || '. Your total is updated.' || COALESCE(' ' || NULLIF(trim(p_note), ''), ''),
    'ORDER_UPDATE', p_order_id::text);

  RETURN true;
END;
$$;

-- Coupons integrity columns & constraints
ALTER TABLE public.coupons
  ADD COLUMN IF NOT EXISTS per_user_limit INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS town_id UUID REFERENCES public.towns(id) ON DELETE CASCADE;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'coupons_used_lte_max') THEN
    ALTER TABLE public.coupons
      ADD CONSTRAINT coupons_used_lte_max CHECK (max_uses IS NULL OR used_count <= max_uses);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'coupons_percent_bps_cap') THEN
    ALTER TABLE public.coupons
      ADD CONSTRAINT coupons_percent_bps_cap CHECK (discount_type <> 'PERCENT_BPS' OR discount_value <= 10000);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_coupon_redemptions_unique
  ON public.coupon_redemptions (coupon_id, user_id, order_id);

-- Fix create_order_v5: respect offers.stackable instead of blindly summing coupon + offer,
-- and fix invalid 'UNPAID' status check to 'INITIATED'.
CREATE OR REPLACE FUNCTION public.create_order_v5(
  p_town_id UUID,
  p_payment_method public.payment_method,
  p_device_lat DOUBLE PRECISION,
  p_device_lng DOUBLE PRECISION,
  p_device_accuracy_m DOUBLE PRECISION,
  p_drop_lat DOUBLE PRECISION,
  p_drop_lng DOUBLE PRECISION,
  p_delivery_address TEXT,
  p_buyer_phone TEXT,
  p_items JSONB,
  p_notes TEXT DEFAULT NULL,
  p_coupon_code TEXT DEFAULT NULL,
  p_address_id UUID DEFAULT NULL,
  p_service_slot TEXT DEFAULT NULL,
  p_receiver_name TEXT DEFAULT NULL,
  p_receiver_phone TEXT DEFAULT NULL,
  p_idempotency_key UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_result JSONB;
  v_order_id UUID;
  v_item BIGINT;
  v_cart BIGINT;
  v_offer_discount BIGINT;
  v_existing_discount BIGINT;
  v_combined_discount BIGINT;
  v_has_stackable BOOLEAN := false;
  v_total BIGINT;
  v_subtotal BIGINT;
  v_coupon_id UUID;
BEGIN
  -- Lock coupon row first when provided to prevent concurrent max_uses races.
  IF p_coupon_code IS NOT NULL AND trim(p_coupon_code) <> '' THEN
    SELECT id INTO v_coupon_id
    FROM public.coupons
    WHERE upper(code) = upper(trim(p_coupon_code)) AND is_active = true
    FOR UPDATE;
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
  v_subtotal := (v_result->>'subtotal_paise')::bigint;

  -- Check per-user coupon limit inside transaction (rolls back order if exceeded).
  IF v_coupon_id IS NOT NULL THEN
    DECLARE
      v_per_user INT := 1;
      v_user_uses INT := 0;
    BEGIN
      SELECT per_user_limit INTO v_per_user FROM public.coupons WHERE id = v_coupon_id;
      SELECT COUNT(*) INTO v_user_uses
      FROM public.coupon_redemptions
      WHERE coupon_id = v_coupon_id AND user_id = auth.uid();
      IF v_user_uses > COALESCE(v_per_user, 1) THEN
        RAISE EXCEPTION 'You have already used this coupon the maximum number of times' USING ERRCODE = 'P0002';
      END IF;
    END;
  END IF;

  SELECT d.item_discount_paise, d.cart_discount_paise
    INTO v_item, v_cart
    FROM public.offer_discounts_for_town(p_items, p_town_id) d;
  v_offer_discount := COALESCE(v_item, 0) + COALESCE(v_cart, 0);

  SELECT COALESCE(discount_paise, 0) INTO v_existing_discount
    FROM public.orders WHERE id = v_order_id;

  -- Only stack offer + coupon when an active offer explicitly sets stackable = true.
  SELECT EXISTS (
    SELECT 1 FROM public.offers o
    WHERE o.status = 'LIVE'
      AND o.stackable = true
      AND (o.town_id IS NULL OR o.town_id = p_town_id)
      AND o.starts_at <= now()
      AND (o.ends_at IS NULL OR o.ends_at >= now())
  ) INTO v_has_stackable;

  IF v_existing_discount > 0 AND v_offer_discount > 0 AND NOT v_has_stackable THEN
    v_combined_discount := LEAST(GREATEST(v_existing_discount, v_offer_discount), v_subtotal);
  ELSE
    v_combined_discount := LEAST(v_existing_discount + v_offer_discount, v_subtotal);
  END IF;

  UPDATE public.orders
     SET discount_paise = v_combined_discount,
         total_paise = GREATEST(0, v_subtotal - v_combined_discount) + delivery_fee_paise
   WHERE id = v_order_id
   RETURNING total_paise INTO v_total;

  UPDATE public.payments
     SET amount_paise = v_total, updated_at = now()
   WHERE order_id = v_order_id AND status IN ('PENDING', 'INITIATED');

  RETURN v_result || jsonb_build_object('total_paise', v_total, 'discount_paise', v_combined_discount);
END;
$$;
GRANT EXECUTE ON FUNCTION public.create_order_v5(
  UUID, public.payment_method, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION,
  DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, JSONB, TEXT, TEXT, UUID, TEXT, TEXT, TEXT, UUID
) TO authenticated;

-- Fix customer_update_order_item / customer_remove_order_item: payment_status, stock, cod cap, release stock.
CREATE OR REPLACE FUNCTION public.customer_update_order_item(
  p_order_id UUID,
  p_item_id UUID,
  p_qty INT
)
RETURNS public.order_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_item public.order_items%ROWTYPE;
  v_listing_stock INT;
  v_min BIGINT := 20000;
  v_cod_max BIGINT := 500000;
  v_subtotal BIGINT;
  v_total BIGINT;
BEGIN
  IF p_qty < 1 OR p_qty > 20 THEN
    RAISE EXCEPTION 'Quantity must be between 1 and 20' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_order FROM public.orders
  WHERE id = p_order_id AND buyer_id = auth.uid()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;
  IF v_order.status <> 'PENDING' OR v_order.payment_status <> 'UNPAID' THEN
    RAISE EXCEPTION 'This order can no longer be edited. Contact support for changes.'
      USING ERRCODE = 'P0013';
  END IF;

  SELECT * INTO v_item FROM public.order_items
  WHERE id = p_item_id AND order_id = p_order_id AND is_removed = false
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order item not found' USING ERRCODE = 'P0004';
  END IF;

  IF v_item.listing_type = 'PRODUCT' THEN
    SELECT stock_qty INTO v_listing_stock FROM public.listings WHERE id = v_item.listing_id;
    IF p_qty > v_item.qty AND COALESCE(v_listing_stock, 0) < (p_qty - v_item.qty) THEN
      RAISE EXCEPTION 'Not enough stock available' USING ERRCODE = 'P0003';
    END IF;
  END IF;

  UPDATE public.order_items
  SET qty = p_qty, line_total_paise = unit_price_paise * p_qty
  WHERE id = p_item_id
  RETURNING * INTO v_item;

  PERFORM public.recalculate_order_totals(p_order_id);

  SELECT COALESCE((SELECT (value)::bigint FROM public.platform_settings WHERE key = 'min_order_paise'), 20000) INTO v_min;
  SELECT COALESCE((SELECT (value)::bigint FROM public.platform_settings WHERE key = 'cod_max_paise'), 500000) INTO v_cod_max;
  SELECT subtotal_paise, total_paise INTO v_subtotal, v_total FROM public.orders WHERE id = p_order_id;

  IF v_subtotal < v_min THEN
    RAISE EXCEPTION 'Order must be at least Rs % before confirmation', round(v_min / 100.0, 2) USING ERRCODE = 'P0014';
  END IF;
  IF v_order.payment_method = 'COD' AND v_total > v_cod_max THEN
    RAISE EXCEPTION 'Cash on Delivery is capped at Rs %', round(v_cod_max / 100.0, 2) USING ERRCODE = 'P0006';
  END IF;

  UPDATE public.payments SET amount_paise = v_total, updated_at = now()
  WHERE order_id = p_order_id AND status IN ('PENDING', 'INITIATED');

  RETURN v_item;
END;
$$;

CREATE OR REPLACE FUNCTION public.customer_remove_order_item(p_order_id UUID, p_item_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_item public.order_items%ROWTYPE;
  v_min BIGINT := 20000;
  v_subtotal BIGINT;
  v_total BIGINT;
  v_res_id UUID;
BEGIN
  SELECT * INTO v_order FROM public.orders
  WHERE id = p_order_id AND buyer_id = auth.uid()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;
  IF v_order.status <> 'PENDING' OR v_order.payment_status <> 'UNPAID' THEN
    RAISE EXCEPTION 'This order can no longer be edited. Contact support for changes.'
      USING ERRCODE = 'P0013';
  END IF;

  UPDATE public.order_items
  SET is_removed = true
  WHERE id = p_item_id AND order_id = p_order_id AND is_removed = false
  RETURNING * INTO v_item;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_item.variant_id IS NULL AND v_item.listing_type = 'PRODUCT' THEN
    UPDATE public.listings SET stock_qty = stock_qty + v_item.qty, is_available = true WHERE id = v_item.listing_id;
  ELSIF v_item.variant_id IS NOT NULL THEN
    FOR v_res_id IN
      SELECT id FROM public.inventory_reservations
      WHERE order_id = p_order_id AND variant_id = v_item.variant_id AND status = 'ACTIVE'
      LIMIT 1 FOR UPDATE
    LOOP
      PERFORM public.release_stock_reservation_atomic(v_res_id);
    END LOOP;
  END IF;

  PERFORM public.recalculate_order_totals(p_order_id);

  SELECT COALESCE((SELECT (value)::bigint FROM public.platform_settings WHERE key = 'min_order_paise'), 20000) INTO v_min;
  SELECT subtotal_paise, total_paise INTO v_subtotal, v_total FROM public.orders WHERE id = p_order_id;
  IF v_subtotal > 0 AND v_subtotal < v_min THEN
    RAISE EXCEPTION 'Order must be at least Rs % before confirmation', round(v_min / 100.0, 2) USING ERRCODE = 'P0014';
  END IF;

  UPDATE public.payments SET amount_paise = v_total, updated_at = now()
  WHERE order_id = p_order_id AND status IN ('PENDING', 'INITIATED');

  RETURN true;
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Inventory, Batch, Delivery-Consume & Supplier Receipt Integrity
-- ----------------------------------------------------------------------------

-- Consume active stock reservations ONCE when an order moves to DELIVERED.
CREATE OR REPLACE FUNCTION public.trg_orders_consume_on_deliver()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res_id UUID;
BEGIN
  IF NEW.status = 'DELIVERED' AND OLD.status IS DISTINCT FROM 'DELIVERED' THEN
    FOR v_res_id IN
      SELECT id FROM public.inventory_reservations
      WHERE order_id = NEW.id AND status = 'ACTIVE'
      FOR UPDATE
    LOOP
      PERFORM public.consume_reserved_stock_atomic(v_res_id);
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_orders_consume_on_deliver ON public.orders;
CREATE TRIGGER trg_orders_consume_on_deliver
  AFTER UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.trg_orders_consume_on_deliver();

-- Fix adjust_stock_atomic: NEVER add stock to batches on DAMAGED/EXPIRED/REDUCTION; decrement instead!
CREATE OR REPLACE FUNCTION public.adjust_stock_atomic(
  p_warehouse_id UUID,
  p_variant_id UUID,
  p_movement_type TEXT,
  p_qty_delta INT,
  p_reason TEXT,
  p_reference_id TEXT DEFAULT NULL,
  p_batch_number TEXT DEFAULT NULL,
  p_expiry_date DATE DEFAULT NULL
)
RETURNS public.inventory
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.inventory%ROWTYPE;
  v_wh_town UUID;
  v_prev_qty INT;
  v_new_qty INT;
BEGIN
  SELECT town_id INTO v_wh_town FROM public.warehouses WHERE id = p_warehouse_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Warehouse not found' USING ERRCODE = 'P0004';
  END IF;

  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER', 'PICKER_PACKER'], v_wh_town) THEN
    RAISE EXCEPTION 'Unauthorized inventory mutation' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.inventory (warehouse_id, variant_id)
  VALUES (p_warehouse_id, p_variant_id)
  ON CONFLICT (warehouse_id, variant_id) DO NOTHING;

  SELECT * INTO v_inv
  FROM public.inventory
  WHERE warehouse_id = p_warehouse_id AND variant_id = p_variant_id
  FOR UPDATE;

  v_prev_qty := v_inv.physical_qty;

  IF p_movement_type IN ('INWARD', 'REPLENISHMENT', 'RETURN') THEN
    IF p_qty_delta <= 0 THEN RAISE EXCEPTION 'Positive quantity required'; END IF;
    UPDATE public.inventory
    SET physical_qty = physical_qty + p_qty_delta, updated_at = now()
    WHERE id = v_inv.id
    RETURNING * INTO v_inv;
  ELSIF p_movement_type = 'REDUCTION' THEN
    IF p_qty_delta >= 0 THEN RAISE EXCEPTION 'Negative delta required for reduction'; END IF;
    IF v_inv.available_qty + p_qty_delta < 0 THEN
      RAISE EXCEPTION 'Insufficient available stock for reduction';
    END IF;
    UPDATE public.inventory
    SET physical_qty = physical_qty + p_qty_delta, updated_at = now()
    WHERE id = v_inv.id
    RETURNING * INTO v_inv;
  ELSIF p_movement_type = 'DAMAGED' THEN
    IF p_qty_delta <= 0 OR p_qty_delta > v_inv.available_qty THEN
      RAISE EXCEPTION 'Invalid damaged quantity';
    END IF;
    UPDATE public.inventory
    SET damaged_qty = damaged_qty + p_qty_delta, updated_at = now()
    WHERE id = v_inv.id
    RETURNING * INTO v_inv;
  ELSIF p_movement_type = 'EXPIRED' THEN
    IF p_qty_delta <= 0 OR p_qty_delta > v_inv.available_qty THEN
      RAISE EXCEPTION 'Invalid expired quantity';
    END IF;
    UPDATE public.inventory
    SET expired_qty = expired_qty + p_qty_delta, updated_at = now()
    WHERE id = v_inv.id
    RETURNING * INTO v_inv;
  ELSIF p_movement_type = 'ADJUSTMENT' THEN
    IF v_inv.physical_qty + p_qty_delta < v_inv.reserved_qty + v_inv.damaged_qty + v_inv.expired_qty THEN
      RAISE EXCEPTION 'Adjustment would violate reserved/damaged/expired floor';
    END IF;
    UPDATE public.inventory
    SET physical_qty = physical_qty + p_qty_delta, updated_at = now()
    WHERE id = v_inv.id
    RETURNING * INTO v_inv;
  ELSE
    RAISE EXCEPTION 'Unsupported movement_type: %', p_movement_type;
  END IF;

  v_new_qty := v_inv.physical_qty;

  INSERT INTO public.stock_movements (
    warehouse_id, variant_id, movement_type, qty_delta, previous_qty, new_qty, reason, reference_id, updated_by
  ) VALUES (
    p_warehouse_id, p_variant_id, p_movement_type, p_qty_delta, v_prev_qty, v_new_qty, p_reason, p_reference_id, auth.uid()
  );

  IF p_batch_number IS NOT NULL AND trim(p_batch_number) <> '' THEN
    IF p_movement_type IN ('INWARD', 'REPLENISHMENT', 'RETURN') THEN
      INSERT INTO public.inventory_batches (warehouse_id, variant_id, batch_number, expiry_date, received_qty, remaining_qty)
      VALUES (p_warehouse_id, p_variant_id, trim(p_batch_number), p_expiry_date, p_qty_delta, p_qty_delta)
      ON CONFLICT (warehouse_id, variant_id, batch_number)
      DO UPDATE SET
        received_qty = public.inventory_batches.received_qty + EXCLUDED.received_qty,
        remaining_qty = public.inventory_batches.remaining_qty + EXCLUDED.remaining_qty,
        expiry_date = COALESCE(EXCLUDED.expiry_date, public.inventory_batches.expiry_date);
    ELSIF p_movement_type IN ('DAMAGED', 'EXPIRED', 'REDUCTION') THEN
      UPDATE public.inventory_batches
         SET remaining_qty = GREATEST(0, remaining_qty - ABS(p_qty_delta))
       WHERE warehouse_id = p_warehouse_id
         AND variant_id = p_variant_id
         AND batch_number = trim(p_batch_number);
    END IF;
  END IF;

  RETURN v_inv;
END;
$$;

-- Fix write_off_expired_stock: cap expired_qty increment at available_qty (no double write-off).
CREATE OR REPLACE FUNCTION public.write_off_expired_stock(p_warehouse_id UUID DEFAULT NULL)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r RECORD;
  v_inv public.inventory%ROWTYPE;
  v_writeoff INT;
  v_batches INT := 0;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER']) THEN
    RAISE EXCEPTION 'Unauthorized stock write-off' USING ERRCODE = '42501';
  END IF;

  FOR r IN
    SELECT b.warehouse_id, b.variant_id, SUM(b.remaining_qty)::int AS qty
    FROM public.inventory_batches b
    WHERE b.remaining_qty > 0
      AND b.expiry_date IS NOT NULL
      AND b.expiry_date < (now() AT TIME ZONE 'Asia/Kolkata')::date
      AND (p_warehouse_id IS NULL OR b.warehouse_id = p_warehouse_id)
    GROUP BY b.warehouse_id, b.variant_id
  LOOP
    UPDATE public.inventory_batches
    SET remaining_qty = 0
    WHERE warehouse_id = r.warehouse_id AND variant_id = r.variant_id
      AND remaining_qty > 0 AND expiry_date IS NOT NULL
      AND expiry_date < (now() AT TIME ZONE 'Asia/Kolkata')::date;

    SELECT * INTO v_inv FROM public.inventory
    WHERE warehouse_id = r.warehouse_id AND variant_id = r.variant_id
    FOR UPDATE;

    IF FOUND THEN
      v_writeoff := LEAST(r.qty, GREATEST(0, v_inv.available_qty));
      IF v_writeoff > 0 THEN
        UPDATE public.inventory
        SET expired_qty = expired_qty + v_writeoff, updated_at = now()
        WHERE id = v_inv.id;

        INSERT INTO public.stock_movements (
          warehouse_id, variant_id, movement_type, qty_delta,
          previous_qty, new_qty, reason, updated_by
        )
        VALUES (
          r.warehouse_id, r.variant_id, 'EXPIRED', -v_writeoff,
          v_inv.physical_qty, v_inv.physical_qty,
          'Expired stock written off from batches', auth.uid()
        );
      END IF;
    END IF;

    v_batches := v_batches + 1;
  END LOOP;

  RETURN v_batches;
END;
$$;

-- New atomic RPC: receive stock WITH supplier_name & cost_paise (fixes silent UPDATE failure).
CREATE OR REPLACE FUNCTION public.receive_stock_with_supplier(
  p_warehouse_id UUID,
  p_variant_id UUID,
  p_qty INT,
  p_reason TEXT DEFAULT 'Stock received into warehouse',
  p_batch_number TEXT DEFAULT NULL,
  p_expiry_date DATE DEFAULT NULL,
  p_supplier_name TEXT DEFAULT NULL,
  p_cost_paise BIGINT DEFAULT NULL
)
RETURNS public.inventory
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.inventory%ROWTYPE;
  v_wh_town UUID;
  v_prev_qty INT;
BEGIN
  SELECT town_id INTO v_wh_town FROM public.warehouses WHERE id = p_warehouse_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Warehouse not found' USING ERRCODE = 'P0004';
  END IF;
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER', 'PICKER_PACKER'], v_wh_town) THEN
    RAISE EXCEPTION 'Unauthorized stock receipt' USING ERRCODE = '42501';
  END IF;
  IF p_qty IS NULL OR p_qty <= 0 THEN
    RAISE EXCEPTION 'Quantity must be positive' USING ERRCODE = 'P0002';
  END IF;
  IF p_cost_paise IS NOT NULL AND p_cost_paise < 0 THEN
    RAISE EXCEPTION 'Cost cannot be negative' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.inventory (warehouse_id, variant_id)
  VALUES (p_warehouse_id, p_variant_id)
  ON CONFLICT (warehouse_id, variant_id) DO NOTHING;

  SELECT * INTO v_inv FROM public.inventory
  WHERE warehouse_id = p_warehouse_id AND variant_id = p_variant_id
  FOR UPDATE;
  v_prev_qty := v_inv.physical_qty;

  UPDATE public.inventory
     SET physical_qty = physical_qty + p_qty, updated_at = now()
   WHERE id = v_inv.id
   RETURNING * INTO v_inv;

  INSERT INTO public.stock_movements (
    warehouse_id, variant_id, movement_type, qty_delta, previous_qty, new_qty,
    reason, supplier_name, cost_paise, updated_by
  ) VALUES (
    p_warehouse_id, p_variant_id, 'INWARD', p_qty, v_prev_qty, v_inv.physical_qty,
    COALESCE(NULLIF(trim(p_reason), ''), 'Stock received into warehouse'),
    NULLIF(trim(COALESCE(p_supplier_name, '')), ''), p_cost_paise, auth.uid()
  );

  IF p_batch_number IS NOT NULL AND trim(p_batch_number) <> '' THEN
    INSERT INTO public.inventory_batches (warehouse_id, variant_id, batch_number, expiry_date, received_qty, remaining_qty)
    VALUES (p_warehouse_id, p_variant_id, trim(p_batch_number), p_expiry_date, p_qty, p_qty)
    ON CONFLICT (warehouse_id, variant_id, batch_number)
    DO UPDATE SET
      received_qty = public.inventory_batches.received_qty + EXCLUDED.received_qty,
      remaining_qty = public.inventory_batches.remaining_qty + EXCLUDED.remaining_qty,
      expiry_date = COALESCE(EXCLUDED.expiry_date, public.inventory_batches.expiry_date);
  END IF;

  RETURN v_inv;
END;
$$;
REVOKE ALL ON FUNCTION public.receive_stock_with_supplier(UUID, UUID, INT, TEXT, TEXT, DATE, TEXT, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_stock_with_supplier(UUID, UUID, INT, TEXT, TEXT, DATE, TEXT, BIGINT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 8. Food-Safety Dietary Type Column & Feature-Flagging Unhardened Verticals
-- ----------------------------------------------------------------------------

ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS dietary_type TEXT
  CHECK (dietary_type IS NULL OR dietary_type IN ('VEG', 'NON_VEG', 'EGG'));

-- Feature-flag unhardened verticals off until Phase 1/2 builds vertical-specific compliance UX.
UPDATE public.services
   SET is_enabled_globally = false, updated_at = now()
 WHERE slug IN ('pharmacy', 'electronics', 'home_services');
