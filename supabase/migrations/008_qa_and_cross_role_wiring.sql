-- ============================================================================
-- OoruLo Migration 008: Cross-Role Fulfillment/Catalog Wiring + QA Simulation
-- Additive & backward-compatible migration.
-- ============================================================================

-- 1. Seed platform toggles for COD & UPI payment methods + public read policy
INSERT INTO public.platform_settings (key, value, description) VALUES
  ('default_serviceability_radius_meters', '10000'::jsonb, 'Default PostGIS delivery radius in meters'),
  ('cod_enabled', 'true'::jsonb, 'Enable or disable Cash on Delivery across customer checkout'),
  ('upi_enabled', 'true'::jsonb, 'Enable or disable UPI deep link & QR across customer checkout')
ON CONFLICT (key) DO NOTHING;

DROP POLICY IF EXISTS "Public read safe platform_settings" ON public.platform_settings;
CREATE POLICY "Public read safe platform_settings" ON public.platform_settings
  FOR SELECT TO anon, authenticated
  USING (key IN ('default_serviceability_radius_meters', 'cod_enabled', 'upi_enabled'));

GRANT SELECT ON public.platform_settings TO anon, authenticated;

-- 2. Auto-propagate every new Customer Order into Warehouse Pick Tasks, Fulfillments & Payments
CREATE OR REPLACE FUNCTION public.propagate_order_to_ops_and_finance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_warehouse_id UUID := 'e1000000-0000-4000-8000-000000000001';
  v_pay_method TEXT;
BEGIN
  -- Ensure central warehouse exists if seeding wasn't run in isolated DB
  SELECT id INTO v_warehouse_id FROM public.warehouses ORDER BY created_at ASC LIMIT 1;

  INSERT INTO public.order_fulfillments (
    order_id,
    service_slug,
    warehouse_id,
    delivery_mode,
    fulfillment_status
  )
  SELECT
    NEW.id,
    'grocery',
    v_warehouse_id,
    'SEPARATE',
    'PENDING'
  WHERE NOT EXISTS (
    SELECT 1 FROM public.order_fulfillments f WHERE f.order_id = NEW.id
  );

  IF v_warehouse_id IS NOT NULL THEN
    INSERT INTO public.order_pick_tasks (
      order_id,
      warehouse_id,
      status
    )
    VALUES (
      NEW.id,
      v_warehouse_id,
      'PENDING'
    )
    ON CONFLICT (order_id, warehouse_id) DO NOTHING;
  END IF;

  v_pay_method := CASE NEW.payment_method::text
    WHEN 'COD' THEN 'COD'
    ELSE 'UPI_INTENT'
  END;

  INSERT INTO public.payments (
    order_id,
    user_id,
    method,
    amount_paise,
    status
  )
  SELECT
    NEW.id,
    NEW.buyer_id,
    v_pay_method,
    NEW.total_paise,
    'PENDING'
  WHERE NOT EXISTS (
    SELECT 1 FROM public.payments p WHERE p.order_id = NEW.id
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_order_propagate_ops_finance ON public.orders;
CREATE TRIGGER trg_order_propagate_ops_finance
  AFTER INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.propagate_order_to_ops_and_finance();

-- Backfill any existing orders missing fulfillments/pick tasks
INSERT INTO public.order_fulfillments (order_id, service_slug, warehouse_id, delivery_mode, fulfillment_status)
SELECT
  o.id,
  'grocery',
  (SELECT id FROM public.warehouses ORDER BY created_at ASC LIMIT 1),
  'SEPARATE',
  CASE o.status::text
    WHEN 'CONFIRMED' THEN 'CONFIRMED'
    WHEN 'PREPARING' THEN 'PICKING'
    WHEN 'OUT_FOR_DELIVERY' THEN 'OUT_FOR_DELIVERY'
    WHEN 'DELIVERED' THEN 'DELIVERED'
    WHEN 'CANCELLED' THEN 'CANCELLED'
    ELSE 'PENDING'
  END
FROM public.orders o
WHERE NOT EXISTS (SELECT 1 FROM public.order_fulfillments f WHERE f.order_id = o.id);

-- 3. Enforce platform payment method toggles server-side on order insert
CREATE OR REPLACE FUNCTION public.enforce_payment_method_toggle()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cod_enabled BOOLEAN := true;
  v_upi_enabled BOOLEAN := true;
BEGIN
  IF NEW.payment_method::text = 'COD' THEN
    SELECT COALESCE((value)::boolean, true) INTO v_cod_enabled
    FROM public.platform_settings WHERE key = 'cod_enabled';
    IF v_cod_enabled = false THEN
      RAISE EXCEPTION 'Cash on Delivery is currently disabled' USING ERRCODE = 'P0006';
    END IF;
  ELSE
    SELECT COALESCE((value)::boolean, true) INTO v_upi_enabled
    FROM public.platform_settings WHERE key = 'upi_enabled';
    IF v_upi_enabled = false THEN
      RAISE EXCEPTION 'UPI payments are currently disabled' USING ERRCODE = 'P0006';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_enforce_payment_toggle ON public.orders;
CREATE TRIGGER trg_orders_enforce_payment_toggle
  BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.enforce_payment_method_toggle();

-- 4. Upgrade transition_order_status to authorize RBAC staff roles + sync fulfillments & payments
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
  v_valid_fsm BOOLEAN := false;
  v_item RECORD;
  v_next_payment_status public.payment_status;
  v_updated_at TIMESTAMPTZ;
BEGIN
  v_actor_id := auth.uid();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT
    o.*,
    s.owner_id AS shop_owner_id
  INTO v_order
  FROM public.orders o
  JOIN public.shops s
    ON s.id = o.shop_id
   AND s.town_id = o.town_id
  WHERE o.id = p_order_id
  FOR UPDATE OF o;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;

  v_is_buyer := (v_order.buyer_id = v_actor_id);
  v_is_seller := (v_order.shop_owner_id = v_actor_id);
  v_is_admin := public.is_town_admin(v_order.town_id);
  v_is_ops_staff := public.has_exact_role(ARRAY[
    'SUPER_ADMIN',
    'ADMIN',
    'OPERATIONS_MANAGER',
    'WAREHOUSE_MANAGER',
    'PICKER_PACKER',
    'DELIVERY_SUPERVISOR',
    'DELIVERY_PARTNER'
  ]);

  IF NOT (v_is_buyer OR v_is_seller OR v_is_admin OR v_is_ops_staff) THEN
    RAISE EXCEPTION 'You are not authorized to update this order' USING ERRCODE = '42501';
  END IF;

  v_valid_fsm := CASE v_order.status
    WHEN 'PENDING' THEN p_to_status IN ('CONFIRMED', 'CANCELLED')
    WHEN 'CONFIRMED' THEN p_to_status IN ('PREPARING', 'OUT_FOR_DELIVERY', 'CANCELLED')
    WHEN 'PREPARING' THEN p_to_status IN ('OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')
    WHEN 'OUT_FOR_DELIVERY' THEN p_to_status IN ('DELIVERED', 'CANCELLED')
    WHEN 'DELIVERED' THEN false
    WHEN 'CANCELLED' THEN false
  END;

  IF NOT v_valid_fsm THEN
    RAISE EXCEPTION 'Illegal order status transition from % to %', v_order.status, p_to_status
      USING ERRCODE = 'P0004';
  END IF;

  IF NOT (v_is_seller OR v_is_admin OR v_is_ops_staff) THEN
    IF NOT (v_order.status = 'PENDING' AND p_to_status = 'CANCELLED') THEN
      RAISE EXCEPTION 'Customers may only cancel orders while PENDING'
        USING ERRCODE = 'P0004';
    END IF;
  END IF;

  v_next_payment_status := v_order.payment_status;

  IF p_to_status = 'CANCELLED' THEN
    FOR v_item IN
      SELECT oi.listing_id, oi.listing_type, oi.qty
      FROM public.order_items oi
      WHERE oi.order_id = p_order_id
      ORDER BY oi.listing_id ASC
    LOOP
      IF v_item.listing_type = 'PRODUCT' THEN
        UPDATE public.listings
        SET stock_qty = stock_qty + v_item.qty
        WHERE id = v_item.listing_id;
      END IF;
    END LOOP;

    UPDATE public.order_fulfillments
    SET fulfillment_status = 'CANCELLED', updated_at = now()
    WHERE order_id = p_order_id;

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
    WHERE order_id = p_order_id AND fulfillment_status IN ('PENDING', 'CONFIRMED', 'PICKING', 'PACKED');
  ELSIF p_to_status = 'DELIVERED' THEN
    UPDATE public.order_fulfillments
    SET fulfillment_status = 'DELIVERED', updated_at = now()
    WHERE order_id = p_order_id AND fulfillment_status <> 'CANCELLED';

    IF v_order.payment_method = 'COD' AND v_order.payment_status = 'UNPAID' THEN
      v_next_payment_status := 'PAID';
      UPDATE public.payments
      SET status = 'COD_COLLECTED', updated_at = now()
      WHERE order_id = p_order_id AND method = 'COD';
    END IF;
  END IF;

  UPDATE public.orders
  SET
    status = p_to_status,
    payment_status = v_next_payment_status
  WHERE id = p_order_id
  RETURNING updated_at INTO v_updated_at;

  INSERT INTO public.order_status_history (
    order_id,
    from_status,
    to_status,
    changed_by,
    reason
  )
  VALUES (
    p_order_id,
    v_order.status,
    p_to_status,
    v_actor_id,
    NULLIF(trim(COALESCE(p_reason, '')), '')
  );

  RETURN jsonb_build_object(
    'id', v_order.id,
    'order_number', v_order.order_number,
    'town_id', v_order.town_id,
    'shop_id', v_order.shop_id,
    'buyer_id', v_order.buyer_id,
    'from_status', v_order.status,
    'status', p_to_status,
    'payment_status', v_next_payment_status,
    'updated_at', v_updated_at
  );
END;
$$;

-- 5. Delivery Run Completion RPC (Atomically completes run, stops, fulfillments & orders + POD log)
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
    OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'DELIVERY_SUPERVISOR', 'OPERATIONS_MANAGER'])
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
  SET
    status = 'COMPLETED',
    completed_at = COALESCE(completed_at, now()),
    updated_at = now()
  WHERE id = p_run_id
  RETURNING * INTO v_run;

  UPDATE public.order_fulfillments f
  SET fulfillment_status = 'DELIVERED', updated_at = now()
  FROM public.delivery_run_fulfillments drf
  WHERE drf.run_id = p_run_id
    AND drf.fulfillment_id = f.id
    AND f.fulfillment_status <> 'CANCELLED';

  -- Advance linked orders to DELIVERED if currently active
  FOR v_order_rec IN
    SELECT DISTINCT o.id, o.status
    FROM public.delivery_run_fulfillments drf
    JOIN public.order_fulfillments f ON f.id = drf.fulfillment_id
    JOIN public.orders o ON o.id = f.order_id
    WHERE drf.run_id = p_run_id
      AND o.status NOT IN ('DELIVERED', 'CANCELLED')
  LOOP
    PERFORM public.transition_order_status(v_order_rec.id, 'DELIVERED', p_pod_note);
  END LOOP;

  PERFORM public.log_audit_event(
    'DELIVERY_RUN_COMPLETED',
    'delivery_run',
    p_run_id::text,
    v_run.town_id,
    jsonb_build_object('pod_note', p_pod_note)
  );

  RETURN v_run;
END;
$$;

-- 6. Sync Catalog / Inventory product directly to Storefront listings so Customers see it immediately
CREATE OR REPLACE FUNCTION public.sync_variant_to_storefront_listing(
  p_product_id UUID,
  p_variant_id UUID,
  p_town_id UUID DEFAULT NULL,
  p_category TEXT DEFAULT 'Grocery Essentials',
  p_price_paise BIGINT DEFAULT NULL,
  p_mrp_paise BIGINT DEFAULT NULL,
  p_image_url TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prod public.products%ROWTYPE;
  v_var public.product_variants%ROWTYPE;
  v_shop_id UUID;
  v_town_id UUID;
  v_listing_id UUID;
  v_avail INT := 0;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'CATALOG_MANAGER', 'INVENTORY_MANAGER']) THEN
    RAISE EXCEPTION 'Unauthorized storefront catalog sync' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_prod FROM public.products WHERE id = p_product_id;
  SELECT * INTO v_var FROM public.product_variants WHERE id = p_variant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product or variant not found';
  END IF;

  SELECT available_qty INTO v_avail
  FROM public.inventory
  WHERE variant_id = p_variant_id
  ORDER BY updated_at DESC
  LIMIT 1;
  v_avail := COALESCE(v_avail, 0);

  IF v_prod.legacy_listing_id IS NOT NULL THEN
    UPDATE public.listings
    SET
      title = v_prod.name,
      category = COALESCE(NULLIF(trim(p_category), ''), category),
      price_paise = COALESCE(p_price_paise, v_var.selling_price_paise, price_paise),
      mrp_paise = COALESCE(p_mrp_paise, v_var.mrp_paise, mrp_paise),
      unit_label = COALESCE(NULLIF(v_var.package_size, ''), unit_label),
      stock_qty = v_avail,
      image_url = COALESCE(p_image_url, image_url),
      is_available = (v_avail > 0 AND v_prod.is_active AND v_var.is_active),
      updated_at = now()
    WHERE id = v_prod.legacy_listing_id;

    RETURN v_prod.legacy_listing_id;
  END IF;

  -- Pick active RETAIL shop in requested town (or any active RETAIL shop)
  SELECT s.id, s.town_id INTO v_shop_id, v_town_id
  FROM public.shops s
  WHERE s.deleted_at IS NULL
    AND (p_town_id IS NULL OR s.town_id = p_town_id)
  ORDER BY (s.shop_kind = 'RETAIL') DESC, s.is_open DESC, s.created_at ASC
  LIMIT 1;

  IF v_shop_id IS NULL THEN
    SELECT s.id, s.town_id INTO v_shop_id, v_town_id
    FROM public.shops s
    WHERE s.deleted_at IS NULL
    ORDER BY (s.shop_kind = 'RETAIL') DESC, s.is_open DESC, s.created_at ASC
    LIMIT 1;
  END IF;

  IF v_shop_id IS NULL THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.listings (
    shop_id,
    town_id,
    listing_type,
    title,
    description,
    category,
    price_paise,
    mrp_paise,
    unit_label,
    stock_qty,
    image_url,
    is_available
  )
  VALUES (
    v_shop_id,
    v_town_id,
    'PRODUCT',
    v_prod.name,
    v_prod.description,
    COALESCE(NULLIF(trim(p_category), ''), 'Grocery Essentials'),
    COALESCE(p_price_paise, v_var.selling_price_paise, 1000),
    GREATEST(
      COALESCE(p_mrp_paise, v_var.mrp_paise, COALESCE(p_price_paise, v_var.selling_price_paise, 1000)),
      COALESCE(p_price_paise, v_var.selling_price_paise, 1000)
    ),
    COALESCE(NULLIF(v_var.package_size, ''), '1 unit'),
    v_avail,
    p_image_url,
    (v_avail > 0 AND v_prod.is_active AND v_var.is_active)
  )
  RETURNING id INTO v_listing_id;

  UPDATE public.products
  SET legacy_listing_id = v_listing_id
  WHERE id = p_product_id;

  RETURN v_listing_id;
END;
$$;

-- 7. Dedicated Quality Assurance & Workflow Simulation Tables
CREATE TABLE IF NOT EXISTS public.qa_scenario_configs (
  scenario_id TEXT PRIMARY KEY,
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.qa_test_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_code TEXT UNIQUE NOT NULL,
  environment TEXT NOT NULL DEFAULT 'production-safe',
  triggered_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  suite_filter TEXT,
  total_count INT NOT NULL DEFAULT 0,
  passed_count INT NOT NULL DEFAULT 0,
  failed_count INT NOT NULL DEFAULT 0,
  blocked_count INT NOT NULL DEFAULT 0,
  skipped_count INT NOT NULL DEFAULT 0,
  disabled_count INT NOT NULL DEFAULT 0,
  duration_ms INT NOT NULL DEFAULT 0,
  summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.qa_test_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES public.qa_test_runs(id) ON DELETE CASCADE,
  scenario_id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  workflow_name TEXT NOT NULL,
  role_code TEXT NOT NULL,
  severity TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'PASSED', 'FAILED', 'BLOCKED', 'SKIPPED', 'DISABLED', 'MANUAL_REQUIRED', 'NOT_IMPLEMENTED'
  )),
  coverage_status TEXT NOT NULL,
  duration_ms INT NOT NULL DEFAULT 0,
  steps_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  expected_result TEXT NOT NULL,
  actual_result TEXT NOT NULL,
  db_verification TEXT,
  realtime_verification TEXT,
  logs TEXT,
  failure_reason TEXT,
  root_cause TEXT,
  recommended_fix TEXT,
  evidence_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_qa_results_run_id ON public.qa_test_results (run_id, category_id);

-- RLS for QA tables: STRICTLY SUPER_ADMIN / ADMIN only
ALTER TABLE public.qa_scenario_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qa_test_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qa_test_results ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "QA managers access qa_scenario_configs" ON public.qa_scenario_configs;
CREATE POLICY "QA managers access qa_scenario_configs" ON public.qa_scenario_configs
  FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN']));

DROP POLICY IF EXISTS "QA managers access qa_test_runs" ON public.qa_test_runs;
CREATE POLICY "QA managers access qa_test_runs" ON public.qa_test_runs
  FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN']));

DROP POLICY IF EXISTS "QA managers access qa_test_results" ON public.qa_test_results;
CREATE POLICY "QA managers access qa_test_results" ON public.qa_test_results
  FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN']));

-- 8. Safe QA Test Data Cleanup RPC (Strictly removes ONLY QA-* prefixed simulation records)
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
  v_deleted_listings INT := 0;
  v_deleted_products INT := 0;
  v_deleted_coupons INT := 0;
  v_deleted_tickets INT := 0;
  v_deleted_brands INT := 0;
  v_deleted_categories INT := 0;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN']) THEN
    RAISE EXCEPTION 'Unauthorized QA cleanup' USING ERRCODE = '42501';
  END IF;

  v_clean_prefix := upper(trim(COALESCE(p_prefix, 'QA-')));
  IF length(v_clean_prefix) < 2 THEN
    RAISE EXCEPTION 'Unsafe QA cleanup prefix';
  END IF;

  DELETE FROM public.listings
  WHERE id IN (
    SELECT legacy_listing_id FROM public.products
    WHERE legacy_listing_id IS NOT NULL
      AND (name LIKE v_clean_prefix || '%' OR lower(slug) LIKE lower(v_clean_prefix) || '%')
  );
  GET DIAGNOSTICS v_deleted_listings = ROW_COUNT;

  DELETE FROM public.products
  WHERE name LIKE v_clean_prefix || '%' OR lower(slug) LIKE lower(v_clean_prefix) || '%';
  GET DIAGNOSTICS v_deleted_products = ROW_COUNT;

  DELETE FROM public.coupons WHERE code LIKE v_clean_prefix || '%';
  GET DIAGNOSTICS v_deleted_coupons = ROW_COUNT;

  DELETE FROM public.support_tickets WHERE subject LIKE v_clean_prefix || '%';
  GET DIAGNOSTICS v_deleted_tickets = ROW_COUNT;

  DELETE FROM public.brands WHERE name LIKE v_clean_prefix || '%';
  GET DIAGNOSTICS v_deleted_brands = ROW_COUNT;

  DELETE FROM public.categories WHERE name LIKE v_clean_prefix || '%';
  GET DIAGNOSTICS v_deleted_categories = ROW_COUNT;

  PERFORM public.log_audit_event(
    'QA_CLEANUP_TEST_DATA',
    'qa_simulation',
    v_clean_prefix,
    NULL,
    jsonb_build_object(
      'listings', v_deleted_listings,
      'products', v_deleted_products,
      'coupons', v_deleted_coupons,
      'tickets', v_deleted_tickets,
      'brands', v_deleted_brands,
      'categories', v_deleted_categories
    )
  );

  RETURN jsonb_build_object(
    'listings', v_deleted_listings,
    'products', v_deleted_products,
    'coupons', v_deleted_coupons,
    'tickets', v_deleted_tickets,
    'brands', v_deleted_brands,
    'categories', v_deleted_categories
  );
END;
$$;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.qa_scenario_configs, public.qa_test_runs, public.qa_test_results TO authenticated;

-- 9. Upgrade get_town_analytics_summary to also authorize RBAC ADMIN / OPERATIONS_MANAGER / FINANCE_MANAGER
CREATE OR REPLACE FUNCTION public.get_town_analytics_summary(p_town_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR (
    NOT public.is_town_admin(p_town_id)
    AND NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'FINANCE_MANAGER'])
  ) THEN
    RAISE EXCEPTION 'Only town administrators may view analytics' USING ERRCODE = '42501';
  END IF;

  RETURN jsonb_build_object(
    'total_shops', (SELECT COUNT(*)::int FROM public.shops WHERE town_id = p_town_id AND deleted_at IS NULL),
    'verified_shops', (SELECT COUNT(*)::int FROM public.shops WHERE town_id = p_town_id AND deleted_at IS NULL AND is_verified = true),
    'total_listings', (SELECT COUNT(*)::int FROM public.listings WHERE town_id = p_town_id AND deleted_at IS NULL),
    'total_orders', (SELECT COUNT(*)::int FROM public.orders WHERE town_id = p_town_id),
    'delivered_orders', (SELECT COUNT(*)::int FROM public.orders WHERE town_id = p_town_id AND status = 'DELIVERED'),
    'gmv_paise', (SELECT COALESCE(SUM(total_paise), 0)::bigint FROM public.orders WHERE town_id = p_town_id AND status <> 'CANCELLED'),
    'events_7d', (SELECT COUNT(*)::int FROM public.analytics_events WHERE town_id = p_town_id AND created_at >= now() - interval '7 days'),
    'waitlist_count', (SELECT COUNT(*)::int FROM public.town_waitlist)
  );
END;
$$;

-- 10. Allow RBAC Catalog / Admin roles to manage storefront listings directly
DROP POLICY IF EXISTS "Catalog RBAC manage listings" ON public.listings;
CREATE POLICY "Catalog RBAC manage listings" ON public.listings
  FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'CATALOG_MANAGER', 'INVENTORY_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'CATALOG_MANAGER', 'INVENTORY_MANAGER']));


