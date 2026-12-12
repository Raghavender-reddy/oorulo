-- ============================================================================
-- OORULO PRD — CUSTOMER EXPERIENCE, GROWTH & REPORTING
--   R-ADDR-01  Saved addresses: max 5, default, radius deliverability
--   R-EDIT-01  Edit/cancel only before confirmation
--   R-BILL-01  Itemised bill view support
--   R-PROMO-01 Coupons already exist; scheduled home banners added here
--   R-LOY-01   Loyalty points earned on delivery, redeemable at checkout
--   R-RPT-01   Date-range business report (orders, sales, products, cash, stock)
--   R-TOWN-01  Create a town with its default service configuration
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. SAVED ADDRESSES (R-ADDR-01)
-- ----------------------------------------------------------------------------
ALTER TABLE public.buyer_addresses
  ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS is_deliverable BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS town_id UUID REFERENCES public.towns(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_buyer_addresses_default
  ON public.buyer_addresses (user_id, is_default DESC);

CREATE OR REPLACE FUNCTION public.trg_buyer_address_deliverability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_point GEOGRAPHY;
  v_radius INT := 5000;
  v_ok BOOLEAN;
BEGIN
  IF NEW.lat IS NULL OR NEW.lng IS NULL THEN
    NEW.is_deliverable := true;
    RETURN NEW;
  END IF;

  SELECT COALESCE((SELECT (value)::int FROM public.platform_settings WHERE key = 'service_radius_meters'), 5000)
  INTO v_radius;

  v_point := ST_SetSRID(ST_MakePoint(NEW.lng, NEW.lat), 4326)::geography;

  SELECT bool_or(ST_DWithin(w.location, v_point, v_radius))
  INTO v_ok
  FROM public.warehouses w
  WHERE w.is_operational = true AND w.location IS NOT NULL
    AND (NEW.town_id IS NULL OR w.town_id = NEW.town_id OR w.is_central = true);

  NEW.is_deliverable := COALESCE(v_ok, true);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_buyer_address_deliverability ON public.buyer_addresses;
CREATE TRIGGER trg_buyer_address_deliverability
  BEFORE INSERT OR UPDATE OF lat, lng, town_id ON public.buyer_addresses
  FOR EACH ROW EXECUTE FUNCTION public.trg_buyer_address_deliverability();

CREATE OR REPLACE FUNCTION public.save_buyer_address(
  p_id UUID,
  p_label TEXT,
  p_address_line TEXT,
  p_landmark TEXT,
  p_phone TEXT,
  p_lat DOUBLE PRECISION DEFAULT NULL,
  p_lng DOUBLE PRECISION DEFAULT NULL,
  p_is_default BOOLEAN DEFAULT false,
  p_town_id UUID DEFAULT NULL
)
RETURNS public.buyer_addresses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.buyer_addresses%ROWTYPE;
  v_count INT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to save an address' USING ERRCODE = '42501';
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.buyer_addresses WHERE user_id = auth.uid();
  IF p_id IS NULL AND v_count >= 5 THEN
    RAISE EXCEPTION 'You can keep up to 5 saved addresses' USING ERRCODE = 'P0012';
  END IF;

  IF p_is_default THEN
    UPDATE public.buyer_addresses SET is_default = false WHERE user_id = auth.uid();
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.buyer_addresses (
      user_id, label, address_line, landmark, phone, lat, lng, is_default, town_id
    )
    VALUES (
      auth.uid(), trim(p_label), trim(p_address_line), NULLIF(trim(COALESCE(p_landmark, '')), ''),
      trim(p_phone), p_lat, p_lng, COALESCE(p_is_default, false), p_town_id
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.buyer_addresses
    SET label = trim(p_label),
        address_line = trim(p_address_line),
        landmark = NULLIF(trim(COALESCE(p_landmark, '')), ''),
        phone = trim(p_phone),
        lat = p_lat,
        lng = p_lng,
        is_default = COALESCE(p_is_default, is_default),
        town_id = COALESCE(p_town_id, town_id)
    WHERE id = p_id AND user_id = auth.uid()
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Address not found' USING ERRCODE = 'P0004';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_buyer_address(UUID, TEXT, TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, BOOLEAN, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_buyer_address(p_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_was_default BOOLEAN;
BEGIN
  DELETE FROM public.buyer_addresses
  WHERE id = p_id AND user_id = auth.uid()
  RETURNING is_default INTO v_was_default;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_was_default THEN
    UPDATE public.buyer_addresses
    SET is_default = true
    WHERE id = (
      SELECT id FROM public.buyer_addresses
      WHERE user_id = auth.uid()
      ORDER BY created_at DESC LIMIT 1
    );
  END IF;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_buyer_address(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. EDIT / CANCEL BEFORE CONFIRMATION (R-ORD-01, R-EDIT-01)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.customer_cancel_order(p_order_id UUID, p_reason TEXT DEFAULT NULL)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
BEGIN
  SELECT * INTO v_order FROM public.orders
  WHERE id = p_order_id AND buyer_id = auth.uid()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;

  IF v_order.status <> 'PENDING' THEN
    RAISE EXCEPTION 'This order is already confirmed. Contact support to make changes.'
      USING ERRCODE = 'P0013';
  END IF;

  UPDATE public.orders
  SET status = 'CANCELLED', updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  UPDATE public.order_fulfillments
  SET fulfillment_status = 'CANCELLED', updated_at = now()
  WHERE order_id = p_order_id AND fulfillment_status IN ('PENDING', 'CONFIRMED');

  INSERT INTO public.order_status_history (order_id, from_status, to_status, changed_by, reason)
  VALUES (p_order_id, 'PENDING', 'CANCELLED', auth.uid(),
          COALESCE(NULLIF(trim(p_reason), ''), 'Cancelled by customer before confirmation'));

  PERFORM public.enqueue_notification(
    auth.uid(), 'Order cancelled',
    'Your order has been cancelled before confirmation.',
    'ORDER_UPDATE', p_order_id::text
  );

  RETURN v_order;
END;
$$;

GRANT EXECUTE ON FUNCTION public.customer_cancel_order(UUID, TEXT) TO authenticated;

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
  v_min BIGINT := 20000;
  v_subtotal BIGINT;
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
  IF v_order.status <> 'PENDING' THEN
    RAISE EXCEPTION 'This order is already confirmed. Contact support to make changes.'
      USING ERRCODE = 'P0013';
  END IF;

  UPDATE public.order_items
  SET qty = p_qty, line_total_paise = unit_price_paise * p_qty
  WHERE id = p_item_id AND order_id = p_order_id
  RETURNING * INTO v_item;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order item not found' USING ERRCODE = 'P0004';
  END IF;

  PERFORM public.recalculate_order_totals(p_order_id);

  SELECT COALESCE((SELECT (value)::bigint FROM public.platform_settings WHERE key = 'min_order_paise'), 20000)
  INTO v_min;

  SELECT subtotal_paise INTO v_subtotal FROM public.orders WHERE id = p_order_id;
  IF v_subtotal < v_min THEN
    RAISE EXCEPTION 'Order must be at least Rs % before confirmation',
      round(v_min / 100.0, 2) USING ERRCODE = 'P0014';
  END IF;

  RETURN v_item;
END;
$$;

GRANT EXECUTE ON FUNCTION public.customer_update_order_item(UUID, UUID, INT) TO authenticated;

CREATE OR REPLACE FUNCTION public.customer_remove_order_item(p_order_id UUID, p_item_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
BEGIN
  SELECT * INTO v_order FROM public.orders
  WHERE id = p_order_id AND buyer_id = auth.uid()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;
  IF v_order.status <> 'PENDING' THEN
    RAISE EXCEPTION 'This order is already confirmed. Contact support to make changes.'
      USING ERRCODE = 'P0013';
  END IF;

  UPDATE public.order_items
  SET is_removed = true
  WHERE id = p_item_id AND order_id = p_order_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  PERFORM public.recalculate_order_totals(p_order_id);
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.customer_remove_order_item(UUID, UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. SCHEDULED HOME BANNERS (R-PROMO-01)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.banners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  town_id UUID REFERENCES public.towns(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 120),
  image_url TEXT NOT NULL,
  link_url TEXT,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_banners_window
  ON public.banners (is_active, starts_at, ends_at, sort_order);

ALTER TABLE public.banners ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active banners" ON public.banners;
CREATE POLICY "Public read active banners" ON public.banners
  FOR SELECT TO anon, authenticated
  USING (is_active = true AND starts_at <= now() AND (ends_at IS NULL OR ends_at >= now()));

DROP POLICY IF EXISTS "Admins manage banners" ON public.banners;
CREATE POLICY "Admins manage banners" ON public.banners
  FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER']));

GRANT SELECT ON public.banners TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.banners TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. LOYALTY POINTS (R-LOY-01)
-- ----------------------------------------------------------------------------
INSERT INTO public.platform_settings (key, value, description) VALUES
  ('loyalty_enabled', 'true'::jsonb, 'Award loyalty points on delivered orders'),
  ('loyalty_points_per_100_rupees', '1'::jsonb, 'Points earned per Rs 100 of a delivered order'),
  ('loyalty_paise_per_point', '100'::jsonb, 'Discount value of one loyalty point in paise')
ON CONFLICT (key) DO UPDATE
SET description = EXCLUDED.description;

CREATE TABLE IF NOT EXISTS public.loyalty_accounts (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  points INT NOT NULL DEFAULT 0 CHECK (points >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.loyalty_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  points_delta INT NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (order_id, reason)
);

ALTER TABLE public.loyalty_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own loyalty account" ON public.loyalty_accounts;
CREATE POLICY "Users read own loyalty account" ON public.loyalty_accounts
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'FINANCE_MANAGER']));

DROP POLICY IF EXISTS "Users read own loyalty transactions" ON public.loyalty_transactions;
CREATE POLICY "Users read own loyalty transactions" ON public.loyalty_transactions
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'FINANCE_MANAGER']));

GRANT SELECT ON public.loyalty_accounts, public.loyalty_transactions TO authenticated;

CREATE OR REPLACE FUNCTION public.award_loyalty_for_order()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_enabled BOOLEAN := true;
  v_rate INT := 1;
  v_points INT;
BEGIN
  IF NEW.status <> 'DELIVERED' OR OLD.status = 'DELIVERED' THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE((SELECT (value)::boolean FROM public.platform_settings WHERE key = 'loyalty_enabled'), true)
  INTO v_enabled;
  IF NOT v_enabled THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE((SELECT (value)::int FROM public.platform_settings WHERE key = 'loyalty_points_per_100_rupees'), 1)
  INTO v_rate;

  v_points := floor(NEW.total_paise / 10000.0)::int * v_rate;
  IF v_points <= 0 THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.loyalty_accounts (user_id, points, updated_at)
  VALUES (NEW.buyer_id, v_points, now())
  ON CONFLICT (user_id) DO UPDATE
  SET points = public.loyalty_accounts.points + EXCLUDED.points,
      updated_at = now();

  INSERT INTO public.loyalty_transactions (user_id, order_id, points_delta, reason)
  VALUES (NEW.buyer_id, NEW.id, v_points, 'ORDER_DELIVERED')
  ON CONFLICT (order_id, reason) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_award_loyalty ON public.orders;
CREATE TRIGGER trg_award_loyalty
  AFTER UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.award_loyalty_for_order();

CREATE OR REPLACE FUNCTION public.redeem_loyalty_points(p_points INT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_balance INT;
  v_paise_per_point BIGINT := 100;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to redeem points' USING ERRCODE = '42501';
  END IF;
  IF p_points IS NULL OR p_points <= 0 THEN
    RAISE EXCEPTION 'Enter a positive number of points' USING ERRCODE = 'P0002';
  END IF;

  SELECT points INTO v_balance FROM public.loyalty_accounts
  WHERE user_id = auth.uid() FOR UPDATE;

  IF NOT FOUND OR v_balance < p_points THEN
    RAISE EXCEPTION 'Not enough loyalty points' USING ERRCODE = 'P0015';
  END IF;

  SELECT COALESCE((SELECT (value)::bigint FROM public.platform_settings WHERE key = 'loyalty_paise_per_point'), 100)
  INTO v_paise_per_point;

  UPDATE public.loyalty_accounts
  SET points = points - p_points, updated_at = now()
  WHERE user_id = auth.uid();

  INSERT INTO public.loyalty_transactions (user_id, order_id, points_delta, reason)
  VALUES (auth.uid(), NULL, -p_points, 'REDEEMED_AT_CHECKOUT');

  RETURN p_points * v_paise_per_point;
END;
$$;

GRANT EXECUTE ON FUNCTION public.redeem_loyalty_points(INT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. DATE-RANGE BUSINESS REPORT (R-RPT-01)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_business_report(
  p_from DATE,
  p_to DATE,
  p_town_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result JSONB;
BEGIN
  IF auth.uid() IS NOT NULL
     AND NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'FINANCE_MANAGER']) THEN
    RAISE EXCEPTION 'Unauthorized report access' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'orders_by_status', COALESCE((
      SELECT jsonb_object_agg(status, cnt)
      FROM (
        SELECT o.status::text AS status, COUNT(*) AS cnt
        FROM public.orders o
        WHERE (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to
          AND (p_town_id IS NULL OR o.town_id = p_town_id)
        GROUP BY o.status
      ) s
    ), '{}'::jsonb),
    'orders_count', (
      SELECT COUNT(*) FROM public.orders o
      WHERE (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to
        AND (p_town_id IS NULL OR o.town_id = p_town_id)
    ),
    'sales_paise', (
      SELECT COALESCE(SUM(o.total_paise), 0) FROM public.orders o
      WHERE o.status = 'DELIVERED'
        AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to
        AND (p_town_id IS NULL OR o.town_id = p_town_id)
    ),
    'average_order_paise', (
      SELECT COALESCE(ROUND(AVG(o.total_paise)), 0) FROM public.orders o
      WHERE o.status = 'DELIVERED'
        AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to
        AND (p_town_id IS NULL OR o.town_id = p_town_id)
    ),
    'cancellations', (
      SELECT COUNT(*) FROM public.orders o
      WHERE o.status = 'CANCELLED'
        AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to
        AND (p_town_id IS NULL OR o.town_id = p_town_id)
    ),
    'failed_deliveries', (
      SELECT COUNT(*) FROM public.order_fulfillments f
      JOIN public.orders o ON o.id = f.order_id
      WHERE f.fulfillment_status = 'FAILED'
        AND (f.updated_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to
        AND (p_town_id IS NULL OR o.town_id = p_town_id)
    ),
    'top_products', COALESCE((
      SELECT jsonb_agg(t)
      FROM (
        SELECT oi.title_snapshot AS title, SUM(oi.qty) AS qty, SUM(oi.line_total_paise) AS sales_paise
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.status = 'DELIVERED'
          AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to
          AND (p_town_id IS NULL OR o.town_id = p_town_id)
        GROUP BY oi.title_snapshot
        ORDER BY SUM(oi.line_total_paise) DESC
        LIMIT 5
      ) t
    ), '[]'::jsonb),
    'bottom_products', COALESCE((
      SELECT jsonb_agg(t)
      FROM (
        SELECT oi.title_snapshot AS title, SUM(oi.qty) AS qty, SUM(oi.line_total_paise) AS sales_paise
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.status = 'DELIVERED'
          AND (o.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to
          AND (p_town_id IS NULL OR o.town_id = p_town_id)
        GROUP BY oi.title_snapshot
        ORDER BY SUM(oi.line_total_paise) ASC
        LIMIT 5
      ) t
    ), '[]'::jsonb),
    'rider_cash', COALESCE((
      SELECT jsonb_build_object(
        'expected_paise', COALESCE(SUM(s.expected_cash_paise), 0),
        'handed_over_paise', COALESCE(SUM(s.handed_over_paise), 0),
        'shortfall_paise', COALESCE(SUM(s.shortfall_paise), 0)
      )
      FROM public.rider_cash_settlements s
      WHERE s.settlement_date BETWEEN p_from AND p_to
    ), '{}'::jsonb),
    'stock_value_paise', COALESCE((
      SELECT SUM(i.available_qty * pv.selling_price_paise)
      FROM public.inventory i
      JOIN public.product_variants pv ON pv.id = i.variant_id
    ), 0)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_business_report(DATE, DATE, UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. CREATE A TOWN WITH ITS DEFAULT SERVICE CONFIG (R-TOWN-01)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_town_with_defaults(
  p_name TEXT,
  p_slug TEXT,
  p_state TEXT,
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_radius_meters INT DEFAULT 5000,
  p_delivery_fee_paise BIGINT DEFAULT 2000,
  p_free_delivery_above_paise BIGINT DEFAULT 0,
  p_is_launched BOOLEAN DEFAULT false
)
RETURNS public.towns
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_town public.towns%ROWTYPE;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN']) THEN
    RAISE EXCEPTION 'Only a super admin can add a town' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.towns (
    name, slug, state, center, service_radius_meters,
    default_search_radius_meters, default_delivery_fee_paise,
    free_delivery_above_paise, is_launched
  )
  VALUES (
    trim(p_name), lower(trim(p_slug)), trim(p_state),
    ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
    GREATEST(p_radius_meters, 1), GREATEST(p_radius_meters, 1),
    p_delivery_fee_paise, p_free_delivery_above_paise, p_is_launched
  )
  RETURNING * INTO v_town;

  INSERT INTO public.service_configs (
    service_id, town_id, is_enabled, delivery_fee_paise,
    free_delivery_above_paise, service_radius_meters
  )
  SELECT s.id, v_town.id, s.is_enabled_globally, p_delivery_fee_paise,
         p_free_delivery_above_paise, p_radius_meters
  FROM public.services s
  ON CONFLICT (service_id, town_id) DO NOTHING;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, town_id, metadata)
  VALUES (auth.uid(), 'TOWN_CREATED', 'town', v_town.id::text, v_town.id,
          jsonb_build_object('name', v_town.name, 'slug', v_town.slug));

  RETURN v_town;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_town_with_defaults(TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, INT, BIGINT, BIGINT, BOOLEAN) TO authenticated;
