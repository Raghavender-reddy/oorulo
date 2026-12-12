-- ============================================================================
-- OORULO PRD — PHASE 1/2 OPERATIONS COMPLETION
--   R-ADM-01  Alert centre (restaurant SLA, shortages, no rider, failed delivery,
--             low stock, low rating, expiring stock)
--   R-DEL-01  Auto-assign setting + least-loaded free rider assignment
--   R-DEL-03  Failed delivery reason + admin alert
--   R-SUB-01  Per-item substitution preference, picker proposal, 5-minute window
--   R-ETA-01  Per-leg delivery estimate
--   R-RATE-01 Post-delivery ratings + low-rating alert
--   R-NOTIF-01 In-app notification helper used by every workflow
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. PLATFORM SETTINGS FOR THE NEW WORKFLOWS (R-CFG-01)
-- ----------------------------------------------------------------------------
INSERT INTO public.platform_settings (key, value, description) VALUES
  ('auto_assign_enabled', 'false'::jsonb, 'Automatically assign ready legs to the least-loaded free rider'),
  ('substitution_window_seconds', '300'::jsonb, 'Customer reply window for a substitution proposal (5 minutes)'),
  ('rating_window_days', '7'::jsonb, 'Days after delivery in which a customer may rate an order'),
  ('alert_highlight_seconds', '600'::jsonb, 'Age after which an open operations alert is highlighted (10 minutes)')
ON CONFLICT (key) DO UPDATE
SET value = EXCLUDED.value,
    description = EXCLUDED.description,
    updated_at = now();

-- Keep the safe public-read whitelist in sync with the settings above.
DROP POLICY IF EXISTS "Public read safe platform_settings" ON public.platform_settings;
CREATE POLICY "Public read safe platform_settings" ON public.platform_settings
  FOR SELECT TO anon, authenticated
  USING (key IN (
    'default_serviceability_radius_meters',
    'service_radius_meters',
    'service_start_ist',
    'service_end_ist',
    'delivery_fee_paise',
    'min_order_paise',
    'cod_max_paise',
    'restaurant_sla_seconds',
    'pilot_town_id',
    'cod_enabled',
    'upi_enabled',
    'auto_assign_enabled',
    'substitution_window_seconds',
    'rating_window_days',
    'alert_highlight_seconds'
  ));

-- ----------------------------------------------------------------------------
-- 2. IN-APP NOTIFICATION HELPER (R-NOTIF-01)
--    SECURITY DEFINER so staff/rider triggers can notify the buyer even though
--    the notifications RLS policy only allows a user to write their own rows.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enqueue_notification(
  p_user_id UUID,
  p_title TEXT,
  p_body TEXT,
  p_notification_type TEXT DEFAULT 'ORDER_UPDATE',
  p_reference_id TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.notifications (user_id, title, body, notification_type, reference_id)
  VALUES (p_user_id, p_title, p_body, COALESCE(p_notification_type, 'ORDER_UPDATE'), p_reference_id)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.enqueue_notification(UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. OPERATIONS ALERT CENTRE (R-ADM-01, R-DEL-03)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ops_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  town_id UUID REFERENCES public.towns(id) ON DELETE SET NULL,
  alert_type TEXT NOT NULL CHECK (alert_type IN (
    'RESTAURANT_SLA_BREACH',
    'PICK_SHORTAGE',
    'NO_RIDER',
    'DELIVERY_FAILED',
    'RESTAURANT_REJECTED',
    'LOW_STOCK',
    'EXPIRING_STOCK',
    'LOW_RATING',
    'PAYMENT_MISMATCH'
  )),
  severity TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  order_id UUID REFERENCES public.orders(id) ON DELETE CASCADE,
  fulfillment_id UUID REFERENCES public.order_fulfillments(id) ON DELETE CASCADE,
  shop_id UUID REFERENCES public.shops(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED')),
  resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ops_alerts_status_created
  ON public.ops_alerts (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ops_alerts_order
  ON public.ops_alerts (order_id);
CREATE INDEX IF NOT EXISTS idx_ops_alerts_type_dedupe
  ON public.ops_alerts (alert_type, order_id, fulfillment_id, created_at DESC);

ALTER TABLE public.ops_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Operations staff read alerts" ON public.ops_alerts;
CREATE POLICY "Operations staff read alerts" ON public.ops_alerts
  FOR SELECT TO authenticated
  USING (public.has_exact_role(ARRAY[
    'SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER',
    'WAREHOUSE_MANAGER', 'DELIVERY_SUPERVISOR', 'CUSTOMER_SUPPORT'
  ]));

DROP POLICY IF EXISTS "Operations staff resolve alerts" ON public.ops_alerts;
CREATE POLICY "Operations staff resolve alerts" ON public.ops_alerts
  FOR UPDATE TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER']));

GRANT SELECT, UPDATE ON public.ops_alerts TO authenticated;

-- Insert-or-dedupe an alert. Returns the new alert id, or NULL when an open
-- alert for the same subject already exists (prevents alert storms).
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

GRANT EXECUTE ON FUNCTION public.raise_ops_alert(TEXT, TEXT, TEXT, TEXT, UUID, UUID, UUID, UUID, JSONB) TO authenticated, service_role;

-- Failed / rejected legs raise an alert immediately (R-DEL-03 / R-ORD-03).
CREATE OR REPLACE FUNCTION public.trg_fulfillment_alert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_buyer UUID;
  v_order_number TEXT;
BEGIN
  IF NEW.fulfillment_status = OLD.fulfillment_status THEN
    RETURN NEW;
  END IF;

  SELECT o.buyer_id, o.order_number INTO v_buyer, v_order_number
  FROM public.orders o WHERE o.id = NEW.order_id;

  IF NEW.fulfillment_status = 'FAILED' THEN
    PERFORM public.raise_ops_alert(
      'DELIVERY_FAILED', 'HIGH',
      'Delivery failed for order ' || COALESCE(v_order_number, NEW.order_id::text),
      COALESCE(NULLIF(trim(NEW.rejection_reason), ''), 'Rider reported a failed delivery.'),
      NEW.order_id, NEW.id, NEW.shop_id,
      (SELECT o.town_id FROM public.orders o WHERE o.id = NEW.order_id)
    );
    PERFORM public.enqueue_notification(
      v_buyer, 'Delivery could not be completed',
      'We could not complete your delivery. Support will contact you about a retry or refund.',
      'ORDER_UPDATE', NEW.order_id::text
    );
  ELSIF NEW.fulfillment_status = 'REJECTED' THEN
    PERFORM public.raise_ops_alert(
      'RESTAURANT_REJECTED', 'HIGH',
      'Restaurant rejected a leg on order ' || COALESCE(v_order_number, NEW.order_id::text),
      COALESCE(NULLIF(trim(NEW.rejection_reason), ''), 'Partner restaurant rejected the food leg.'),
      NEW.order_id, NEW.id, NEW.shop_id,
      (SELECT o.town_id FROM public.orders o WHERE o.id = NEW.order_id)
    );
    PERFORM public.enqueue_notification(
      v_buyer, 'Restaurant could not accept your food order',
      'Our team is resolving this. You can keep the grocery items or contact support.',
      'ORDER_UPDATE', NEW.order_id::text
    );
  ELSIF NEW.fulfillment_status IN ('DELIVERED', 'CONFIRMED', 'PREPARING', 'OUT_FOR_DELIVERY') THEN
    PERFORM public.enqueue_notification(
      v_buyer,
      CASE NEW.fulfillment_status
        WHEN 'CONFIRMED' THEN 'Order confirmed'
        WHEN 'PREPARING' THEN 'Your order is being prepared'
        WHEN 'OUT_FOR_DELIVERY' THEN 'Your order is out for delivery'
        ELSE 'Order delivered'
      END,
      'Order ' || COALESCE(v_order_number, NEW.order_id::text) ||
        ' is now ' || replace(NEW.fulfillment_status, '_', ' ') || '.',
      'ORDER_UPDATE', NEW.order_id::text
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_fulfillment_alert ON public.order_fulfillments;
CREATE TRIGGER trg_fulfillment_alert
  AFTER UPDATE OF fulfillment_status ON public.order_fulfillments
  FOR EACH ROW EXECUTE FUNCTION public.trg_fulfillment_alert();

-- Low stock / expiring stock alert as inventory changes (R-INV-05, R-ADM-01).
CREATE OR REPLACE FUNCTION public.trg_inventory_alert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_variant public.product_variants%ROWTYPE;
  v_warehouse public.warehouses%ROWTYPE;
BEGIN
  SELECT * INTO v_variant FROM public.product_variants WHERE id = NEW.variant_id;
  SELECT * INTO v_warehouse FROM public.warehouses WHERE id = NEW.warehouse_id;

  IF NEW.available_qty <= NEW.min_stock_threshold THEN
    PERFORM public.raise_ops_alert(
      'LOW_STOCK',
      CASE WHEN NEW.available_qty = 0 THEN 'HIGH' ELSE 'MEDIUM' END,
      'Low stock: ' || COALESCE(v_variant.variant_name, 'item'),
      'Available quantity is ' || NEW.available_qty || ' (threshold ' || NEW.min_stock_threshold || ') at ' ||
        COALESCE(v_warehouse.name, 'warehouse') || '.',
      NULL, NULL, NULL, v_warehouse.town_id,
      jsonb_build_object('variant_id', NEW.variant_id, 'available_qty', NEW.available_qty)
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_inventory_alert ON public.inventory;
CREATE TRIGGER trg_inventory_alert
  AFTER INSERT OR UPDATE OF physical_qty, reserved_qty, damaged_qty, expired_qty, min_stock_threshold
  ON public.inventory
  FOR EACH ROW EXECUTE FUNCTION public.trg_inventory_alert();

-- ----------------------------------------------------------------------------
-- 4. ALERT SCANNERS — run on demand from the Admin alert centre, plus every
--    time an operations screen loads. Idempotent by design.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.scan_ops_alerts(p_town_id UUID DEFAULT NULL)
RETURNS SETOF public.ops_alerts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r RECORD;
  v_count INT;
BEGIN
  IF auth.uid() IS NOT NULL
     AND NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'WAREHOUSE_MANAGER', 'DELIVERY_SUPERVISOR']) THEN
    RAISE EXCEPTION 'Unauthorized alert scan' USING ERRCODE = '42501';
  END IF;

  -- Restaurant legs past their acceptance SLA (R-ORD-03).
  FOR r IN
    SELECT f.*, o.order_number, o.town_id AS order_town_id
    FROM public.order_fulfillments f
    JOIN public.orders o ON o.id = f.order_id
    WHERE f.fulfillment_status = 'PENDING'
      AND f.leg_type = 'RESTAURANT_FOOD'
      AND f.sla_expires_at IS NOT NULL
      AND f.sla_expires_at < now()
      AND (p_town_id IS NULL OR o.town_id = p_town_id)
  LOOP
    PERFORM public.raise_ops_alert(
      'RESTAURANT_SLA_BREACH', 'HIGH',
      'Restaurant did not reply for order ' || COALESCE(r.order_number, r.order_id::text),
      'No accept/reject response before the 5-minute reply limit. Contact the restaurant or cancel the food leg.',
      r.order_id, r.id, r.shop_id, r.order_town_id
    );
  END LOOP;

  -- Ready legs waiting too long without a rider (R-DEL-01).
  FOR r IN
    SELECT f.*, o.order_number, o.town_id AS order_town_id
    FROM public.order_fulfillments f
    JOIN public.orders o ON o.id = f.order_id
    WHERE f.fulfillment_status = 'READY_FOR_PICKUP'
      AND f.updated_at < now() - INTERVAL '10 minutes'
      AND NOT EXISTS (
        SELECT 1 FROM public.delivery_run_fulfillments drf
        WHERE drf.fulfillment_id = f.id AND drf.is_active = true
      )
      AND (p_town_id IS NULL OR o.town_id = p_town_id)
  LOOP
    PERFORM public.raise_ops_alert(
      'NO_RIDER', 'HIGH',
      'No rider assigned for order ' || COALESCE(r.order_number, r.order_id::text),
      'This leg has been ready for more than 10 minutes without a rider.',
      r.order_id, r.id, r.shop_id, r.order_town_id
    );
  END LOOP;

  -- Low stock snapshot (covers stock seeded before the trigger existed).
  FOR r IN
    SELECT i.*, pv.variant_name, w.name AS warehouse_name, w.town_id AS warehouse_town_id
    FROM public.inventory i
    JOIN public.product_variants pv ON pv.id = i.variant_id
    JOIN public.warehouses w ON w.id = i.warehouse_id
    WHERE i.available_qty <= i.min_stock_threshold
      AND pv.is_active = true
      AND (p_town_id IS NULL OR w.town_id = p_town_id OR w.is_central = true)
  LOOP
    PERFORM public.raise_ops_alert(
      'LOW_STOCK',
      CASE WHEN r.available_qty = 0 THEN 'HIGH' ELSE 'MEDIUM' END,
      'Low stock: ' || r.variant_name,
      'Available quantity is ' || r.available_qty || ' at ' || r.warehouse_name || '.',
      NULL, NULL, NULL, r.warehouse_town_id,
      jsonb_build_object('variant_id', r.variant_id, 'available_qty', r.available_qty)
    );
  END LOOP;

  -- Expiring batches within 7 days (R-INV-05).
  SELECT COUNT(*) INTO v_count FROM public.ops_alerts WHERE status = 'OPEN';
  FOR r IN
    SELECT b.*, pv.variant_name, w.name AS warehouse_name, w.town_id AS warehouse_town_id
    FROM public.inventory_batches b
    JOIN public.product_variants pv ON pv.id = b.variant_id
    JOIN public.warehouses w ON w.id = b.warehouse_id
    WHERE b.remaining_qty > 0
      AND b.expiry_date IS NOT NULL
      AND b.expiry_date <= (now() AT TIME ZONE 'Asia/Kolkata')::date + 7
      AND (p_town_id IS NULL OR w.town_id = p_town_id OR w.is_central = true)
  LOOP
    PERFORM public.raise_ops_alert(
      'EXPIRING_STOCK', 'MEDIUM',
      'Expiring soon: ' || r.variant_name,
      'Batch ' || r.batch_number || ' expires on ' || r.expiry_date || ' with ' || r.remaining_qty || ' units left.',
      NULL, NULL, NULL, r.warehouse_town_id,
      jsonb_build_object('batch_id', r.id, 'variant_id', r.variant_id, 'expiry_date', r.expiry_date)
    );
  END LOOP;

  RETURN QUERY
    SELECT * FROM public.ops_alerts
    WHERE status = 'OPEN'
      AND (p_town_id IS NULL OR town_id = p_town_id OR town_id IS NULL)
    ORDER BY
      CASE severity WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
      created_at DESC
    LIMIT 200;
END;
$$;

GRANT EXECUTE ON FUNCTION public.scan_ops_alerts(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.resolve_ops_alert(p_alert_id UUID, p_note TEXT)
RETURNS public.ops_alerts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_alert public.ops_alerts%ROWTYPE;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER']) THEN
    RAISE EXCEPTION 'Only operations managers can resolve alerts' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(trim(COALESCE(p_note, '')), '') IS NULL THEN
    RAISE EXCEPTION 'A resolution note is required' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.ops_alerts
  SET status = 'RESOLVED',
      resolved_by = auth.uid(),
      resolution_note = trim(p_note),
      resolved_at = now()
  WHERE id = p_alert_id
  RETURNING * INTO v_alert;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Alert not found' USING ERRCODE = 'P0004';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (auth.uid(), 'ALERT_RESOLVED', 'ops_alert', p_alert_id::text,
          jsonb_build_object('note', trim(p_note), 'alert_type', v_alert.alert_type));

  RETURN v_alert;
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_ops_alert(UUID, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. AUTO-ASSIGN (R-DEL-01)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.auto_assign_rider(p_run_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_run public.delivery_runs%ROWTYPE;
  v_partner public.delivery_partners%ROWTYPE;
  v_previous UUID;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'DELIVERY_SUPERVISOR']) THEN
    RAISE EXCEPTION 'Unauthorized rider assignment' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_run FROM public.delivery_runs WHERE id = p_run_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery run not found' USING ERRCODE = 'P0004';
  END IF;
  v_previous := v_run.delivery_partner_id;

  SELECT dp.* INTO v_partner
  FROM public.delivery_partners dp
  WHERE dp.is_active = true
    AND dp.is_available = true
    AND (v_run.town_id IS NULL OR dp.town_id IS NULL OR dp.town_id = v_run.town_id)
  ORDER BY (
    SELECT COUNT(*) FROM public.delivery_runs r
    WHERE r.delivery_partner_id = dp.id
      AND r.status NOT IN ('COMPLETED', 'CANCELLED', 'FAILED')
  ) ASC,
  dp.last_seen_at DESC NULLS LAST,
  dp.created_at ASC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No free rider is available' USING ERRCODE = 'P0008';
  END IF;

  UPDATE public.delivery_runs
  SET delivery_partner_id = v_partner.id,
      status = CASE WHEN status = 'CANCELLED' THEN status ELSE 'ASSIGNED' END,
      updated_at = now()
  WHERE id = p_run_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(), 'RIDER_AUTO_ASSIGNED', 'delivery_run', p_run_id::text,
    jsonb_build_object('partner_id', v_partner.id, 'previous_partner_id', v_previous)
  );

  PERFORM public.enqueue_notification(
    v_partner.user_id,
    'New delivery run assigned',
    'Run ' || v_run.run_number || ' has been assigned to you.',
    'DELIVERY_UPDATE', p_run_id::text
  );

  RETURN jsonb_build_object(
    'run_id', p_run_id,
    'run_number', v_run.run_number,
    'delivery_partner_id', v_partner.id
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.auto_assign_rider(UUID) TO authenticated;

-- Assign every ready, unassigned leg in a town using the least-loaded riders.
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
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'DELIVERY_SUPERVISOR']) THEN
    RAISE EXCEPTION 'Unauthorized rider assignment' USING ERRCODE = '42501';
  END IF;

  FOR r IN
    SELECT f.*, o.town_id AS order_town_id, o.delivery_address, o.delivery_location
    FROM public.order_fulfillments f
    JOIN public.orders o ON o.id = f.order_id
    WHERE f.fulfillment_status = 'READY_FOR_PICKUP'
      AND NOT EXISTS (
        SELECT 1 FROM public.delivery_run_fulfillments drf
        WHERE drf.fulfillment_id = f.id AND drf.is_active = true
      )
      AND (p_town_id IS NULL OR o.town_id = p_town_id)
  LOOP
    SELECT dp.* INTO v_partner
    FROM public.delivery_partners dp
    WHERE dp.is_active = true AND dp.is_available = true
      AND (r.order_town_id IS NULL OR dp.town_id IS NULL OR dp.town_id = r.order_town_id)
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

    INSERT INTO public.delivery_stops (run_id, fulfillment_id, stop_sequence, stop_type, label, address, lat, lng, status)
    SELECT
      v_run_id, r.id,
      COALESCE((SELECT MAX(stop_sequence) FROM public.delivery_stops WHERE run_id = v_run_id), 0) + 1,
      'DROP', 'Customer delivery', COALESCE(r.delivery_address, 'Delivery address'),
      ST_Y(r.delivery_location::geometry), ST_X(r.delivery_location::geometry), 'PENDING'
    WHERE r.delivery_location IS NOT NULL;

    PERFORM public.enqueue_notification(
      v_partner.user_id, 'New delivery assigned',
      'A ready order leg has been assigned to you.', 'DELIVERY_UPDATE', r.id::text
    );

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.auto_assign_ready_legs(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. PER-LEG DELIVERY ESTIMATE (R-ETA-01)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.estimate_fulfillment_eta(p_fulfillment_id UUID)
RETURNS TABLE (minutes_remaining INT, window_text TEXT, leg_status TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_leg public.order_fulfillments%ROWTYPE;
  v_base INT;
  v_travel INT := 10;
BEGIN
  SELECT * INTO v_leg FROM public.order_fulfillments WHERE id = p_fulfillment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fulfillment leg not found' USING ERRCODE = 'P0004';
  END IF;

  v_base := CASE v_leg.fulfillment_status
    WHEN 'PENDING' THEN 45
    WHEN 'CONFIRMED' THEN 40
    WHEN 'PICKING' THEN 30
    WHEN 'PREPARING' THEN 30
    WHEN 'PACKED' THEN 20
    WHEN 'READY_FOR_PICKUP' THEN 20
    WHEN 'OUT_FOR_DELIVERY' THEN 10
    WHEN 'DELIVERED' THEN 0
    ELSE NULL
  END;

  IF v_base IS NULL THEN
    RETURN QUERY SELECT NULL::INT, 'Not available'::TEXT, v_leg.fulfillment_status;
    RETURN;
  END IF;

  IF v_leg.fulfillment_status NOT IN ('OUT_FOR_DELIVERY', 'DELIVERED') THEN
    v_travel := 10;
  END IF;

  RETURN QUERY SELECT
    (v_base + CASE WHEN v_leg.fulfillment_status = 'DELIVERED' THEN 0 ELSE v_travel END),
    CASE
      WHEN v_leg.fulfillment_status = 'DELIVERED' THEN 'Delivered'
      ELSE 'About ' || (v_base + v_travel) || ' min'
    END,
    v_leg.fulfillment_status;
END;
$$;

GRANT EXECUTE ON FUNCTION public.estimate_fulfillment_eta(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. SUBSTITUTION WORKFLOW (R-SUB-01)
-- ----------------------------------------------------------------------------
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS substitution_preference TEXT NOT NULL DEFAULT 'REMOVE',
  ADD COLUMN IF NOT EXISTS substitution_status TEXT NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS proposed_variant_id UUID REFERENCES public.product_variants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS proposed_title TEXT,
  ADD COLUMN IF NOT EXISTS proposed_price_paise BIGINT,
  ADD COLUMN IF NOT EXISTS substitution_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS substitution_responded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_removed BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.order_items DROP CONSTRAINT IF EXISTS order_items_substitution_preference_check;
ALTER TABLE public.order_items
  ADD CONSTRAINT order_items_substitution_preference_check
  CHECK (substitution_preference IN ('REMOVE', 'SUBSTITUTE'));

ALTER TABLE public.order_items DROP CONSTRAINT IF EXISTS order_items_substitution_status_check;
ALTER TABLE public.order_items
  ADD CONSTRAINT order_items_substitution_status_check
  CHECK (substitution_status IN ('NONE', 'PROPOSED', 'ACCEPTED', 'DECLINED', 'EXPIRED'));

CREATE OR REPLACE FUNCTION public.recalculate_order_totals(p_order_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_subtotal BIGINT;
BEGIN
  SELECT COALESCE(SUM(line_total_paise), 0) INTO v_subtotal
  FROM public.order_items
  WHERE order_id = p_order_id AND is_removed = false;

  UPDATE public.orders
  SET subtotal_paise = v_subtotal,
      total_paise = GREATEST(0, v_subtotal + delivery_fee_paise),
      updated_at = now()
  WHERE id = p_order_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.propose_substitution(
  p_order_item_id UUID,
  p_variant_id UUID,
  p_note TEXT DEFAULT NULL
)
RETURNS public.order_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item public.order_items%ROWTYPE;
  v_variant public.product_variants%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_window INT := 300;
BEGIN
  IF NOT public.has_exact_role(ARRAY[
    'SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'WAREHOUSE_MANAGER', 'PICKER_PACKER'
  ]) THEN
    RAISE EXCEPTION 'Only warehouse staff can propose substitutions' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_item FROM public.order_items WHERE id = p_order_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order item not found' USING ERRCODE = 'P0004';
  END IF;
  IF v_item.substitution_preference <> 'SUBSTITUTE' THEN
    RAISE EXCEPTION 'Customer asked for this item to be removed, not substituted' USING ERRCODE = 'P0004';
  END IF;

  SELECT * INTO v_variant FROM public.product_variants WHERE id = p_variant_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Substitute variant not found' USING ERRCODE = 'P0004';
  END IF;

  SELECT COALESCE((SELECT (value)::int FROM public.platform_settings WHERE key = 'substitution_window_seconds'), 300)
  INTO v_window;

  UPDATE public.order_items
  SET substitution_status = 'PROPOSED',
      proposed_variant_id = v_variant.id,
      proposed_title = v_variant.variant_name,
      proposed_price_paise = v_variant.selling_price_paise,
      substitution_expires_at = now() + make_interval(secs => v_window),
      substitution_responded_at = NULL
  WHERE id = p_order_item_id
  RETURNING * INTO v_item;

  SELECT * INTO v_order FROM public.orders WHERE id = v_item.order_id;

  PERFORM public.enqueue_notification(
    v_order.buyer_id,
    'Substitute available for ' || v_item.title_snapshot,
    'We suggest ' || v_variant.variant_name || ' at Rs ' ||
      round(v_variant.selling_price_paise / 100.0, 2) || '. Reply within ' ||
      (v_window / 60) || ' minutes or the item is removed.',
    'SUBSTITUTION', v_item.id::text
  );

  RETURN v_item;
END;
$$;

GRANT EXECUTE ON FUNCTION public.propose_substitution(UUID, UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.respond_substitution(
  p_order_item_id UUID,
  p_accept BOOLEAN
)
RETURNS public.order_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item public.order_items%ROWTYPE;
  v_order public.orders%ROWTYPE;
BEGIN
  SELECT oi.* INTO v_item
  FROM public.order_items oi
  JOIN public.orders o ON o.id = oi.order_id
  WHERE oi.id = p_order_item_id AND o.buyer_id = auth.uid()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order item not found' USING ERRCODE = 'P0004';
  END IF;

  IF v_item.substitution_status <> 'PROPOSED' THEN
    RAISE EXCEPTION 'No substitution is awaiting your reply' USING ERRCODE = 'P0004';
  END IF;

  IF v_item.substitution_expires_at IS NOT NULL AND v_item.substitution_expires_at < now() THEN
    UPDATE public.order_items
    SET substitution_status = 'EXPIRED', is_removed = true, substitution_responded_at = now()
    WHERE id = p_order_item_id
    RETURNING * INTO v_item;
  ELSIF p_accept THEN
    UPDATE public.order_items
    SET substitution_status = 'ACCEPTED',
        variant_id = proposed_variant_id,
        title_snapshot = COALESCE(proposed_title, title_snapshot),
        unit_price_paise = COALESCE(proposed_price_paise, unit_price_paise),
        line_total_paise = COALESCE(proposed_price_paise, unit_price_paise) * qty,
        substitution_responded_at = now()
    WHERE id = p_order_item_id
    RETURNING * INTO v_item;
  ELSE
    UPDATE public.order_items
    SET substitution_status = 'DECLINED', is_removed = true, substitution_responded_at = now()
    WHERE id = p_order_item_id
    RETURNING * INTO v_item;
  END IF;

  PERFORM public.recalculate_order_totals(v_item.order_id);

  SELECT * INTO v_order FROM public.orders WHERE id = v_item.order_id;
  PERFORM public.enqueue_notification(
    v_order.buyer_id,
    'Substitution updated',
    v_item.title_snapshot || ' is now ' || lower(v_item.substitution_status) || '.',
    'ORDER_UPDATE', v_item.order_id::text
  );

  RETURN v_item;
END;
$$;

GRANT EXECUTE ON FUNCTION public.respond_substitution(UUID, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.expire_stale_substitutions(p_order_id UUID DEFAULT NULL)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INT;
BEGIN
  WITH expired AS (
    UPDATE public.order_items
    SET substitution_status = 'EXPIRED', is_removed = true, substitution_responded_at = now()
    WHERE substitution_status = 'PROPOSED'
      AND substitution_expires_at IS NOT NULL
      AND substitution_expires_at < now()
      AND (p_order_id IS NULL OR order_id = p_order_id)
    RETURNING order_id
  )
  SELECT COUNT(*) INTO v_count FROM expired;

  IF p_order_id IS NOT NULL THEN
    PERFORM public.recalculate_order_totals(p_order_id);
  END IF;

  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.expire_stale_substitutions(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 8. POST-DELIVERY RATINGS (R-RATE-01)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_ratings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  buyer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  delivery_rating INT NOT NULL CHECK (delivery_rating BETWEEN 1 AND 5),
  item_ratings JSONB NOT NULL DEFAULT '[]'::jsonb,
  comment TEXT CHECK (comment IS NULL OR char_length(comment) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.order_ratings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Buyers read own ratings" ON public.order_ratings;
CREATE POLICY "Buyers read own ratings" ON public.order_ratings
  FOR SELECT TO authenticated
  USING (buyer_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CUSTOMER_SUPPORT']));

DROP POLICY IF EXISTS "Buyers insert own ratings" ON public.order_ratings;
CREATE POLICY "Buyers insert own ratings" ON public.order_ratings
  FOR INSERT TO authenticated
  WITH CHECK (buyer_id = auth.uid());

GRANT SELECT, INSERT ON public.order_ratings TO authenticated;

CREATE OR REPLACE FUNCTION public.trg_low_rating_alert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
BEGIN
  IF NEW.delivery_rating <= 2 THEN
    SELECT * INTO v_order FROM public.orders WHERE id = NEW.order_id;
    PERFORM public.raise_ops_alert(
      'LOW_RATING', 'HIGH',
      'Low delivery rating (' || NEW.delivery_rating || '/5)',
      COALESCE(NULLIF(trim(NEW.comment), ''), 'Customer rated the delivery poorly. Follow up.'),
      NEW.order_id, NULL, NULL, v_order.town_id,
      jsonb_build_object('delivery_rating', NEW.delivery_rating, 'buyer_id', NEW.buyer_id)
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_low_rating_alert ON public.order_ratings;
CREATE TRIGGER trg_low_rating_alert
  AFTER INSERT ON public.order_ratings
  FOR EACH ROW EXECUTE FUNCTION public.trg_low_rating_alert();

CREATE OR REPLACE FUNCTION public.submit_order_rating(
  p_order_id UUID,
  p_delivery_rating INT,
  p_item_ratings JSONB DEFAULT '[]'::jsonb,
  p_comment TEXT DEFAULT NULL
)
RETURNS public.order_ratings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_window INT := 7;
  v_row public.order_ratings%ROWTYPE;
BEGIN
  SELECT * INTO v_order FROM public.orders
  WHERE id = p_order_id AND buyer_id = auth.uid();

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;
  IF v_order.status <> 'DELIVERED' THEN
    RAISE EXCEPTION 'You can rate an order only after it is delivered' USING ERRCODE = 'P0004';
  END IF;

  SELECT COALESCE((SELECT (value)::int FROM public.platform_settings WHERE key = 'rating_window_days'), 7)
  INTO v_window;

  IF v_order.updated_at < now() - make_interval(days => v_window) THEN
    RAISE EXCEPTION 'The % day rating window has closed', v_window USING ERRCODE = 'P0004';
  END IF;

  IF p_delivery_rating < 1 OR p_delivery_rating > 5 THEN
    RAISE EXCEPTION 'Delivery rating must be between 1 and 5' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.order_ratings (order_id, buyer_id, delivery_rating, item_ratings, comment)
  VALUES (p_order_id, auth.uid(), p_delivery_rating, COALESCE(p_item_ratings, '[]'::jsonb), NULLIF(trim(p_comment), ''))
  ON CONFLICT (order_id) DO NOTHING
  RETURNING * INTO v_row;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'This order has already been rated' USING ERRCODE = 'P0009';
  END IF;

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_order_rating(UUID, INT, JSONB, TEXT) TO authenticated;
