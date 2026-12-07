-- ============================================================================
-- 003_marketplace_full.sql
-- Complete Multi-Town Hyperlocal Marketplace Schema:
--   - Profiles & Auth Trigger + Delegated Town Admins (RBAC)
--   - Retail Shops & Service Providers + Unified Listings (PRODUCT & SERVICE)
--   - Atomic Orders, Order Items, Status History & Real-time Order Messaging
--   - Verified Buyer Reviews & Ratings (with automatic shop rating rollup)
--   - Push Tokens & Basic Analytics Events
--   - Supabase Storage Bucket ('marketplace-media') & Storage RLS
--   - PostGIS 10 km Nearby Discovery, Atomic Checkout & FSM RPCs
-- ============================================================================

-- 1. Custom ENUMs (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_role') THEN
    CREATE TYPE public.user_role AS ENUM ('BUYER', 'SELLER', 'SUPER_ADMIN');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'town_staff_role') THEN
    CREATE TYPE public.town_staff_role AS ENUM ('TOWN_MANAGER', 'TOWN_SUPPORT');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'shop_kind') THEN
    CREATE TYPE public.shop_kind AS ENUM ('RETAIL', 'SERVICE_PROVIDER', 'HYBRID');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'listing_type') THEN
    CREATE TYPE public.listing_type AS ENUM ('PRODUCT', 'SERVICE');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'order_status') THEN
    CREATE TYPE public.order_status AS ENUM (
      'PENDING',
      'CONFIRMED',
      'PREPARING',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'CANCELLED'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'payment_method') THEN
    CREATE TYPE public.payment_method AS ENUM ('COD', 'UPI_INTENT', 'UPI_QR');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'payment_status') THEN
    CREATE TYPE public.payment_status AS ENUM (
      'UNPAID',
      'PENDING_VERIFICATION',
      'PAID',
      'REFUNDED'
    );
  END IF;
END
$$;

-- 2. Core Tables

-- 2.1 profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone TEXT,
  role public.user_role NOT NULL DEFAULT 'BUYER',
  preferred_town_id UUID REFERENCES public.towns(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Auto-create profile when a user signs up via Supabase Auth
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT;
  v_phone TEXT;
  v_requested_role TEXT;
  v_initial_role public.user_role := 'BUYER';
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
  v_requested_role := upper(COALESCE(NEW.raw_user_meta_data->>'role', 'BUYER'));
  IF v_requested_role = 'SELLER' THEN
    v_initial_role := 'SELLER';
  END IF;

  INSERT INTO public.profiles (id, full_name, phone, role)
  VALUES (NEW.id, v_full_name, v_phone, v_initial_role)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Backfill profiles for any auth.users created before this migration
INSERT INTO public.profiles (id, full_name, phone, role)
SELECT
  u.id,
  COALESCE(
    NULLIF(trim(u.raw_user_meta_data->>'full_name'), ''),
    NULLIF(split_part(COALESCE(u.email, ''), '@', 1), ''),
    'Neighbour'
  ),
  COALESCE(NULLIF(trim(u.phone), ''), NULLIF(trim(u.raw_user_meta_data->>'phone'), '')),
  'BUYER'::public.user_role
FROM auth.users u
ON CONFLICT (id) DO NOTHING;

-- 2.2 town_admins
CREATE TABLE IF NOT EXISTS public.town_admins (
  town_id UUID NOT NULL REFERENCES public.towns(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  staff_role public.town_staff_role NOT NULL DEFAULT 'TOWN_MANAGER',
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (town_id, user_id)
);

-- 2.3 shops (Retail stores & Local Service providers)
CREATE TABLE IF NOT EXISTS public.shops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id),
  town_id UUID NOT NULL REFERENCES public.towns(id),
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  shop_kind public.shop_kind NOT NULL DEFAULT 'RETAIL',
  category TEXT NOT NULL,
  description TEXT,
  phone_whatsapp TEXT NOT NULL,
  upi_id TEXT,
  address_line TEXT NOT NULL,
  landmark TEXT,
  location GEOGRAPHY(Point, 4326) NOT NULL,
  delivery_radius_meters INT NOT NULL DEFAULT 10000 CHECK (delivery_radius_meters BETWEEN 500 AND 25000),
  min_order_paise BIGINT NOT NULL DEFAULT 0 CHECK (min_order_paise >= 0),
  delivery_fee_paise BIGINT CHECK (delivery_fee_paise IS NULL OR delivery_fee_paise >= 0),
  is_open BOOLEAN NOT NULL DEFAULT true,
  is_verified BOOLEAN NOT NULL DEFAULT false,
  is_featured BOOLEAN NOT NULL DEFAULT false,
  featured_until TIMESTAMPTZ,
  cover_image_url TEXT,
  avg_rating NUMERIC(3, 2) NOT NULL DEFAULT 0,
  review_count INT NOT NULL DEFAULT 0,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (town_id, slug),
  UNIQUE (id, town_id)
);

DROP TRIGGER IF EXISTS trg_shops_updated_at ON public.shops;
CREATE TRIGGER trg_shops_updated_at
  BEFORE UPDATE ON public.shops
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Promote buyer profile to SELLER when creating a shop
CREATE OR REPLACE FUNCTION public.promote_shop_owner_to_seller()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.profiles
  SET role = 'SELLER'
  WHERE id = NEW.owner_id
    AND role = 'BUYER';
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_promote_shop_owner ON public.shops;
CREATE TRIGGER trg_promote_shop_owner
  AFTER INSERT ON public.shops
  FOR EACH ROW EXECUTE FUNCTION public.promote_shop_owner_to_seller();

-- 2.4 listings (Unified Retail Products & Local Services)
CREATE TABLE IF NOT EXISTS public.listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  town_id UUID NOT NULL,
  listing_type public.listing_type NOT NULL DEFAULT 'PRODUCT',
  title TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL,
  price_paise BIGINT NOT NULL CHECK (price_paise >= 0),
  mrp_paise BIGINT CHECK (mrp_paise IS NULL OR mrp_paise >= price_paise),
  unit_label TEXT NOT NULL DEFAULT '1 unit',
  stock_qty INT NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  service_duration_mins INT CHECK (service_duration_mins IS NULL OR service_duration_mins > 0),
  image_url TEXT,
  is_available BOOLEAN NOT NULL DEFAULT true,
  is_featured BOOLEAN NOT NULL DEFAULT false,
  featured_until TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (shop_id, town_id) REFERENCES public.shops(id, town_id) ON DELETE CASCADE,
  UNIQUE (id, town_id)
);

DROP TRIGGER IF EXISTS trg_listings_updated_at ON public.listings;
CREATE TRIGGER trg_listings_updated_at
  BEFORE UPDATE ON public.listings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2.5 orders
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT UNIQUE NOT NULL,
  town_id UUID NOT NULL REFERENCES public.towns(id),
  buyer_id UUID NOT NULL REFERENCES public.profiles(id),
  shop_id UUID NOT NULL,
  status public.order_status NOT NULL DEFAULT 'PENDING',
  payment_method public.payment_method NOT NULL,
  payment_status public.payment_status NOT NULL DEFAULT 'UNPAID',
  subtotal_paise BIGINT NOT NULL CHECK (subtotal_paise >= 0),
  delivery_fee_paise BIGINT NOT NULL DEFAULT 0 CHECK (delivery_fee_paise >= 0),
  commission_paise BIGINT NOT NULL DEFAULT 0 CHECK (commission_paise >= 0),
  total_paise BIGINT NOT NULL CHECK (total_paise >= 0),
  delivery_address TEXT NOT NULL,
  delivery_location GEOGRAPHY(Point, 4326),
  buyer_phone TEXT NOT NULL,
  service_slot TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (shop_id, town_id) REFERENCES public.shops(id, town_id)
);

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2.6 order_items
CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  listing_id UUID NOT NULL REFERENCES public.listings(id),
  listing_type public.listing_type NOT NULL,
  title_snapshot TEXT NOT NULL,
  unit_price_paise BIGINT NOT NULL CHECK (unit_price_paise >= 0),
  qty INT NOT NULL CHECK (qty > 0),
  line_total_paise BIGINT NOT NULL CHECK (line_total_paise >= 0)
);

-- 2.7 order_status_history
CREATE TABLE IF NOT EXISTS public.order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  from_status public.order_status,
  to_status public.order_status NOT NULL,
  changed_by UUID NOT NULL REFERENCES public.profiles(id),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2.8 order_messages (Real-time buyer <-> seller messaging)
CREATE TABLE IF NOT EXISTS public.order_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_name TEXT NOT NULL,
  body TEXT NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2.9 reviews (Verified order reviews & ratings)
CREATE TABLE IF NOT EXISTS public.reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID UNIQUE NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  shop_id UUID NOT NULL,
  town_id UUID NOT NULL,
  buyer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (shop_id, town_id) REFERENCES public.shops(id, town_id) ON DELETE CASCADE
);

DROP TRIGGER IF EXISTS trg_reviews_updated_at ON public.reviews;
CREATE TRIGGER trg_reviews_updated_at
  BEFORE UPDATE ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.sync_shop_rating_stats()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_shop_id UUID;
BEGIN
  v_shop_id := COALESCE(NEW.shop_id, OLD.shop_id);
  UPDATE public.shops s
  SET
    avg_rating = COALESCE((
      SELECT ROUND(AVG(r.rating)::numeric, 2)
      FROM public.reviews r
      WHERE r.shop_id = v_shop_id
    ), 0),
    review_count = (
      SELECT COUNT(*)::int
      FROM public.reviews r
      WHERE r.shop_id = v_shop_id
    )
  WHERE s.id = v_shop_id;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_shop_rating_stats ON public.reviews;
CREATE TRIGGER trg_sync_shop_rating_stats
  AFTER INSERT OR UPDATE OR DELETE ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.sync_shop_rating_stats();

-- 2.10 push_tokens
CREATE TABLE IF NOT EXISTS public.push_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token TEXT UNIQUE NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('ANDROID_PWA', 'IOS_PWA', 'DESKTOP_WEB')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_push_tokens_updated_at ON public.push_tokens;
CREATE TRIGGER trg_push_tokens_updated_at
  BEFORE UPDATE ON public.push_tokens
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2.11 analytics_events
CREATE TABLE IF NOT EXISTS public.analytics_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  town_id UUID REFERENCES public.towns(id) ON DELETE SET NULL,
  event_name TEXT NOT NULL,
  entity_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Indexes
CREATE INDEX IF NOT EXISTS idx_shops_location_gist
  ON public.shops USING GIST (location);

CREATE INDEX IF NOT EXISTS idx_shops_name_trgm
  ON public.shops USING GIN (name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_listings_title_trgm
  ON public.listings USING GIN (title gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_shops_town_open_active
  ON public.shops (town_id, is_open)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_listings_town_cat_avail_active
  ON public.listings (town_id, category, is_available)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_listings_shop_active
  ON public.listings (shop_id, is_available)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_orders_town_status_created
  ON public.orders (town_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_buyer_created
  ON public.orders (buyer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_shop_status_created
  ON public.orders (shop_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id
  ON public.order_items (order_id);

CREATE INDEX IF NOT EXISTS idx_order_status_history_order_id
  ON public.order_status_history (order_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_order_messages_order_created
  ON public.order_messages (order_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_reviews_shop_created
  ON public.reviews (shop_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_push_tokens_user_id
  ON public.push_tokens (user_id);

CREATE INDEX IF NOT EXISTS idx_analytics_events_town_created
  ON public.analytics_events (town_id, created_at DESC);

-- 4. RBAC Helpers & Field Guards
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'SUPER_ADMIN'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_town_admin(p_town_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.town_admins ta
      WHERE ta.town_id = p_town_id
        AND ta.user_id = auth.uid()
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.guard_shop_privileged_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_town_admin(NEW.town_id) THEN
    IF NEW.is_verified IS DISTINCT FROM OLD.is_verified
       OR NEW.is_featured IS DISTINCT FROM OLD.is_featured
       OR NEW.featured_until IS DISTINCT FROM OLD.featured_until
       OR NEW.town_id IS DISTINCT FROM OLD.town_id
       OR NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
      RAISE EXCEPTION 'Only town administrators may modify verification, featured status, or ownership'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_shop_privileged_fields ON public.shops;
CREATE TRIGGER trg_guard_shop_privileged_fields
  BEFORE UPDATE ON public.shops
  FOR EACH ROW EXECUTE FUNCTION public.guard_shop_privileged_fields();

CREATE OR REPLACE FUNCTION public.guard_listing_privileged_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_town_admin(NEW.town_id) THEN
    IF NEW.is_featured IS DISTINCT FROM OLD.is_featured
       OR NEW.featured_until IS DISTINCT FROM OLD.featured_until
       OR NEW.town_id IS DISTINCT FROM OLD.town_id
       OR NEW.shop_id IS DISTINCT FROM OLD.shop_id THEN
      RAISE EXCEPTION 'Only town administrators may modify featured status or shop assignment'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_listing_privileged_fields ON public.listings;
CREATE TRIGGER trg_guard_listing_privileged_fields
  BEFORE UPDATE ON public.listings
  FOR EACH ROW EXECUTE FUNCTION public.guard_listing_privileged_fields();

-- 5. RPCs

-- 5.1 get_nearby_listings (10 km PostGIS filtering + search + category + type)
CREATE OR REPLACE FUNCTION public.get_nearby_listings(
  p_town_id UUID,
  p_lat DOUBLE PRECISION DEFAULT NULL,
  p_lng DOUBLE PRECISION DEFAULT NULL,
  p_radius_meters INT DEFAULT 10000,
  p_listing_type public.listing_type DEFAULT NULL,
  p_category TEXT DEFAULT NULL,
  p_search TEXT DEFAULT NULL,
  p_limit INT DEFAULT 30,
  p_offset INT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ref_point GEOGRAPHY;
  v_has_user_coords BOOLEAN := false;
  v_effective_radius INT;
  v_search_term TEXT;
  v_items JSONB;
  v_total_count INT;
BEGIN
  v_effective_radius := GREATEST(COALESCE(p_radius_meters, 10000), 500);
  v_search_term := NULLIF(trim(COALESCE(p_search, '')), '');

  IF p_lat IS NOT NULL AND p_lng IS NOT NULL THEN
    v_ref_point := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography;
    v_has_user_coords := true;
  ELSE
    SELECT t.center INTO v_ref_point
    FROM public.towns t
    WHERE t.id = p_town_id;
  END IF;

  IF v_ref_point IS NULL THEN
    RETURN jsonb_build_object('items', '[]'::jsonb, 'total_count', 0);
  END IF;

  WITH filtered AS (
    SELECT
      l.id,
      l.shop_id,
      l.town_id,
      l.listing_type,
      l.title,
      l.description,
      l.category,
      l.price_paise,
      l.mrp_paise,
      l.unit_label,
      l.stock_qty,
      l.service_duration_mins,
      l.image_url,
      l.is_available,
      (l.is_featured AND (l.featured_until IS NULL OR l.featured_until > now())) AS listing_is_featured,
      (s.is_featured AND (s.featured_until IS NULL OR s.featured_until > now())) AS shop_is_featured,
      l.created_at,
      s.name AS shop_name,
      s.slug AS shop_slug,
      s.shop_kind,
      s.category AS shop_category,
      s.phone_whatsapp AS shop_phone_whatsapp,
      s.upi_id AS shop_upi_id,
      s.address_line AS shop_address_line,
      s.landmark AS shop_landmark,
      s.delivery_radius_meters AS shop_delivery_radius_meters,
      s.min_order_paise AS shop_min_order_paise,
      COALESCE(s.delivery_fee_paise, t.default_delivery_fee_paise) AS shop_delivery_fee_paise,
      s.is_open AS shop_is_open,
      s.is_verified AS shop_is_verified,
      s.avg_rating AS shop_avg_rating,
      s.review_count AS shop_review_count,
      ST_Y(s.location::geometry) AS shop_lat,
      ST_X(s.location::geometry) AS shop_lng,
      ROUND((ST_Distance(s.location, v_ref_point) / 1000.0)::numeric, 2)::double precision AS distance_km,
      ST_Distance(s.location, v_ref_point) AS distance_meters
    FROM public.listings l
    JOIN public.shops s
      ON s.id = l.shop_id
     AND s.town_id = l.town_id
    JOIN public.towns t
      ON t.id = s.town_id
    WHERE l.town_id = p_town_id
      AND l.deleted_at IS NULL
      AND s.deleted_at IS NULL
      AND l.is_available = true
      AND (
        NOT v_has_user_coords
        OR ST_DWithin(s.location, v_ref_point, v_effective_radius)
      )
      AND (p_listing_type IS NULL OR l.listing_type = p_listing_type)
      AND (p_category IS NULL OR trim(p_category) = '' OR l.category = p_category)
      AND (
        v_search_term IS NULL
        OR l.title ILIKE '%' || v_search_term || '%'
        OR s.name ILIKE '%' || v_search_term || '%'
        OR COALESCE(l.description, '') ILIKE '%' || v_search_term || '%'
      )
  ),
  counted AS (
    SELECT COUNT(*)::int AS total_count FROM filtered
  ),
  paged AS (
    SELECT *
    FROM filtered
    ORDER BY
      (CASE
        WHEN listing_is_featured THEN 0
        WHEN shop_is_featured THEN 1
        ELSE 2
      END) ASC,
      shop_is_open DESC,
      distance_meters ASC,
      created_at DESC
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 30), 100))
    OFFSET GREATEST(0, COALESCE(p_offset, 0))
  )
  SELECT
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', p.id,
            'shop_id', p.shop_id,
            'town_id', p.town_id,
            'listing_type', p.listing_type,
            'title', p.title,
            'description', p.description,
            'category', p.category,
            'price_paise', p.price_paise,
            'mrp_paise', p.mrp_paise,
            'unit_label', p.unit_label,
            'stock_qty', p.stock_qty,
            'service_duration_mins', p.service_duration_mins,
            'image_url', p.image_url,
            'is_available', p.is_available,
            'is_featured', (p.listing_is_featured OR p.shop_is_featured),
            'created_at', p.created_at,
            'shop_name', p.shop_name,
            'shop_slug', p.shop_slug,
            'shop_kind', p.shop_kind,
            'shop_category', p.shop_category,
            'shop_phone_whatsapp', p.shop_phone_whatsapp,
            'shop_upi_id', p.shop_upi_id,
            'shop_address_line', p.shop_address_line,
            'shop_landmark', p.shop_landmark,
            'shop_delivery_radius_meters', p.shop_delivery_radius_meters,
            'shop_min_order_paise', p.shop_min_order_paise,
            'shop_delivery_fee_paise', p.shop_delivery_fee_paise,
            'shop_is_open', p.shop_is_open,
            'shop_is_verified', p.shop_is_verified,
            'shop_avg_rating', p.shop_avg_rating::double precision,
            'shop_review_count', p.shop_review_count,
            'shop_lat', p.shop_lat,
            'shop_lng', p.shop_lng,
            'distance_km', p.distance_km
          )
        )
        FROM paged p
      ),
      '[]'::jsonb
    ),
    (SELECT total_count FROM counted)
  INTO v_items, v_total_count;

  RETURN jsonb_build_object(
    'items', v_items,
    'total_count', COALESCE(v_total_count, 0)
  );
END;
$$;

-- 5.2 get_nearby_shops (for Map View & Shop Directory)
CREATE OR REPLACE FUNCTION public.get_nearby_shops(
  p_town_id UUID,
  p_lat DOUBLE PRECISION DEFAULT NULL,
  p_lng DOUBLE PRECISION DEFAULT NULL,
  p_radius_meters INT DEFAULT 10000,
  p_category TEXT DEFAULT NULL,
  p_shop_kind public.shop_kind DEFAULT NULL,
  p_search TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ref_point GEOGRAPHY;
  v_has_user_coords BOOLEAN := false;
  v_effective_radius INT;
  v_search_term TEXT;
  v_shops JSONB;
BEGIN
  v_effective_radius := GREATEST(COALESCE(p_radius_meters, 10000), 500);
  v_search_term := NULLIF(trim(COALESCE(p_search, '')), '');

  IF p_lat IS NOT NULL AND p_lng IS NOT NULL THEN
    v_ref_point := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography;
    v_has_user_coords := true;
  ELSE
    SELECT t.center INTO v_ref_point
    FROM public.towns t
    WHERE t.id = p_town_id;
  END IF;

  IF v_ref_point IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'owner_id', s.owner_id,
        'town_id', s.town_id,
        'name', s.name,
        'slug', s.slug,
        'shop_kind', s.shop_kind,
        'category', s.category,
        'description', s.description,
        'phone_whatsapp', s.phone_whatsapp,
        'upi_id', s.upi_id,
        'address_line', s.address_line,
        'landmark', s.landmark,
        'lat', ST_Y(s.location::geometry),
        'lng', ST_X(s.location::geometry),
        'delivery_radius_meters', s.delivery_radius_meters,
        'min_order_paise', s.min_order_paise,
        'delivery_fee_paise', COALESCE(s.delivery_fee_paise, t.default_delivery_fee_paise),
        'is_open', s.is_open,
        'is_verified', s.is_verified,
        'is_featured', (s.is_featured AND (s.featured_until IS NULL OR s.featured_until > now())),
        'cover_image_url', s.cover_image_url,
        'avg_rating', s.avg_rating::double precision,
        'review_count', s.review_count,
        'distance_km', ROUND((ST_Distance(s.location, v_ref_point) / 1000.0)::numeric, 2)::double precision
      )
      ORDER BY
        (s.is_featured AND (s.featured_until IS NULL OR s.featured_until > now())) DESC,
        s.is_open DESC,
        ST_Distance(s.location, v_ref_point) ASC
    ),
    '[]'::jsonb
  )
  INTO v_shops
  FROM public.shops s
  JOIN public.towns t ON t.id = s.town_id
  WHERE s.town_id = p_town_id
    AND s.deleted_at IS NULL
    AND (NOT v_has_user_coords OR ST_DWithin(s.location, v_ref_point, v_effective_radius))
    AND (p_category IS NULL OR trim(p_category) = '' OR s.category = p_category)
    AND (p_shop_kind IS NULL OR s.shop_kind = p_shop_kind)
    AND (
      v_search_term IS NULL
      OR s.name ILIKE '%' || v_search_term || '%'
      OR COALESCE(s.description, '') ILIKE '%' || v_search_term || '%'
    );

  RETURN v_shops;
END;
$$;

-- 5.3 create_order_atomic (Products + Service Bookings)
CREATE OR REPLACE FUNCTION public.create_order_atomic(
  p_town_id UUID,
  p_shop_id UUID,
  p_items JSONB,
  p_payment_method public.payment_method,
  p_delivery_address TEXT,
  p_buyer_phone TEXT,
  p_delivery_lat DOUBLE PRECISION DEFAULT NULL,
  p_delivery_lng DOUBLE PRECISION DEFAULT NULL,
  p_service_slot TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_buyer_id UUID;
  v_shop RECORD;
  v_req RECORD;
  v_listing public.listings%ROWTYPE;
  v_resolved_items JSONB := '[]'::jsonb;
  v_subtotal_paise BIGINT := 0;
  v_delivery_fee_paise BIGINT := 0;
  v_commission_paise BIGINT := 0;
  v_total_paise BIGINT := 0;
  v_line_total BIGINT := 0;
  v_order_id UUID;
  v_order_number TEXT;
  v_delivery_geog GEOGRAPHY;
  v_created_at TIMESTAMPTZ;
BEGIN
  v_buyer_id := auth.uid();
  IF v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to place an order' USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Order must contain at least one item' USING ERRCODE = '22023';
  END IF;

  IF NULLIF(trim(COALESCE(p_delivery_address, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Delivery or service address is required' USING ERRCODE = '22023';
  END IF;

  IF NULLIF(trim(COALESCE(p_buyer_phone, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Phone number is required' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_items) AS elem
    WHERE (elem->>'listing_id') IS NULL
       OR COALESCE((elem->>'qty')::int, 0) <= 0
  ) THEN
    RAISE EXCEPTION 'Every order item must specify a valid listing_id and positive qty'
      USING ERRCODE = '22023';
  END IF;

  SELECT
    s.*,
    t.default_delivery_fee_paise,
    t.free_delivery_above_paise,
    t.commission_bps
  INTO v_shop
  FROM public.shops s
  JOIN public.towns t ON t.id = s.town_id
  WHERE s.id = p_shop_id
    AND s.town_id = p_town_id
    AND s.deleted_at IS NULL
  FOR SHARE OF s;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shop not found in selected town' USING ERRCODE = 'P0002';
  END IF;

  IF NOT v_shop.is_open THEN
    RAISE EXCEPTION 'Shop "%" is currently closed and not accepting orders', v_shop.name
      USING ERRCODE = 'P0002';
  END IF;

  FOR v_req IN
    SELECT
      (elem->>'listing_id')::uuid AS listing_id,
      SUM((elem->>'qty')::int)::int AS qty
    FROM jsonb_array_elements(p_items) AS elem
    GROUP BY 1
    ORDER BY 1 ASC
  LOOP
    SELECT *
    INTO v_listing
    FROM public.listings l
    WHERE l.id = v_req.listing_id
      AND l.shop_id = p_shop_id
      AND l.town_id = p_town_id
      AND l.deleted_at IS NULL
    FOR UPDATE;

    IF NOT FOUND OR NOT v_listing.is_available THEN
      RAISE EXCEPTION 'Item is unavailable or does not belong to this shop'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_listing.listing_type = 'PRODUCT' THEN
      IF v_listing.stock_qty < v_req.qty THEN
        RAISE EXCEPTION 'Insufficient stock for "%" (available: %, requested: %)',
          v_listing.title, v_listing.stock_qty, v_req.qty
          USING ERRCODE = 'P0001';
      END IF;

      UPDATE public.listings
      SET stock_qty = stock_qty - v_req.qty
      WHERE id = v_listing.id;
    END IF;

    v_line_total := v_listing.price_paise * v_req.qty;
    v_subtotal_paise := v_subtotal_paise + v_line_total;

    v_resolved_items := v_resolved_items || jsonb_build_array(
      jsonb_build_object(
        'listing_id', v_listing.id,
        'listing_type', v_listing.listing_type,
        'title_snapshot', v_listing.title,
        'unit_price_paise', v_listing.price_paise,
        'qty', v_req.qty,
        'line_total_paise', v_line_total
      )
    );
  END LOOP;

  IF v_subtotal_paise < v_shop.min_order_paise THEN
    RAISE EXCEPTION 'Minimum order for "%" is % paise (current subtotal: % paise)',
      v_shop.name, v_shop.min_order_paise, v_subtotal_paise
      USING ERRCODE = 'P0003';
  END IF;

  v_delivery_fee_paise := COALESCE(v_shop.delivery_fee_paise, v_shop.default_delivery_fee_paise, 0);
  IF v_shop.free_delivery_above_paise > 0 AND v_subtotal_paise >= v_shop.free_delivery_above_paise THEN
    v_delivery_fee_paise := 0;
  END IF;

  v_commission_paise := (v_subtotal_paise * COALESCE(v_shop.commission_bps, 0)) / 10000;
  v_total_paise := v_subtotal_paise + v_delivery_fee_paise;

  IF p_delivery_lat IS NOT NULL AND p_delivery_lng IS NOT NULL THEN
    v_delivery_geog := ST_SetSRID(ST_MakePoint(p_delivery_lng, p_delivery_lat), 4326)::geography;
  END IF;

  v_order_number := 'ORL-' || to_char(now(), 'YYMMDD') || '-' ||
    upper(substring(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO public.orders (
    order_number,
    town_id,
    buyer_id,
    shop_id,
    status,
    payment_method,
    payment_status,
    subtotal_paise,
    delivery_fee_paise,
    commission_paise,
    total_paise,
    delivery_address,
    delivery_location,
    buyer_phone,
    service_slot,
    notes
  )
  VALUES (
    v_order_number,
    p_town_id,
    v_buyer_id,
    p_shop_id,
    'PENDING',
    p_payment_method,
    'UNPAID',
    v_subtotal_paise,
    v_delivery_fee_paise,
    v_commission_paise,
    v_total_paise,
    trim(p_delivery_address),
    v_delivery_geog,
    trim(p_buyer_phone),
    NULLIF(trim(COALESCE(p_service_slot, '')), ''),
    NULLIF(trim(COALESCE(p_notes, '')), '')
  )
  RETURNING id, created_at INTO v_order_id, v_created_at;

  INSERT INTO public.order_items (
    order_id,
    listing_id,
    listing_type,
    title_snapshot,
    unit_price_paise,
    qty,
    line_total_paise
  )
  SELECT
    v_order_id,
    r.listing_id,
    r.listing_type,
    r.title_snapshot,
    r.unit_price_paise,
    r.qty,
    r.line_total_paise
  FROM jsonb_to_recordset(v_resolved_items) AS r(
    listing_id UUID,
    listing_type public.listing_type,
    title_snapshot TEXT,
    unit_price_paise BIGINT,
    qty INT,
    line_total_paise BIGINT
  );

  INSERT INTO public.order_status_history (
    order_id,
    from_status,
    to_status,
    changed_by,
    reason
  )
  VALUES (
    v_order_id,
    NULL,
    'PENDING',
    v_buyer_id,
    'Order placed by customer'
  );

  RETURN jsonb_build_object(
    'id', v_order_id,
    'order_number', v_order_number,
    'town_id', p_town_id,
    'buyer_id', v_buyer_id,
    'shop_id', p_shop_id,
    'status', 'PENDING',
    'payment_method', p_payment_method,
    'payment_status', 'UNPAID',
    'subtotal_paise', v_subtotal_paise,
    'delivery_fee_paise', v_delivery_fee_paise,
    'commission_paise', v_commission_paise,
    'total_paise', v_total_paise,
    'delivery_address', trim(p_delivery_address),
    'buyer_phone', trim(p_buyer_phone),
    'service_slot', NULLIF(trim(COALESCE(p_service_slot, '')), ''),
    'notes', NULLIF(trim(COALESCE(p_notes, '')), ''),
    'created_at', v_created_at,
    'items', v_resolved_items,
    'shop', jsonb_build_object(
      'id', v_shop.id,
      'name', v_shop.name,
      'slug', v_shop.slug,
      'phone_whatsapp', v_shop.phone_whatsapp,
      'upi_id', v_shop.upi_id,
      'address_line', v_shop.address_line
    )
  );
END;
$$;

-- 5.4 transition_order_status (FSM + stock restoration)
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

  IF NOT (v_is_buyer OR v_is_seller OR v_is_admin) THEN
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

  IF NOT (v_is_seller OR v_is_admin) THEN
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

    IF v_order.payment_status = 'PAID' THEN
      v_next_payment_status := 'REFUNDED';
    END IF;
  ELSIF p_to_status = 'DELIVERED'
    AND v_order.payment_method = 'COD'
    AND v_order.payment_status = 'UNPAID' THEN
    v_next_payment_status := 'PAID';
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

-- 5.5 mark_order_payment_status
CREATE OR REPLACE FUNCTION public.mark_order_payment_status(
  p_order_id UUID,
  p_payment_status public.payment_status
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
  v_updated_at TIMESTAMPTZ;
BEGIN
  v_actor_id := auth.uid();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT o.*, s.owner_id AS shop_owner_id
  INTO v_order
  FROM public.orders o
  JOIN public.shops s ON s.id = o.shop_id AND s.town_id = o.town_id
  WHERE o.id = p_order_id
  FOR UPDATE OF o;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0004';
  END IF;

  v_is_buyer := (v_order.buyer_id = v_actor_id);
  v_is_seller := (v_order.shop_owner_id = v_actor_id);
  v_is_admin := public.is_town_admin(v_order.town_id);

  IF NOT (v_is_buyer OR v_is_seller OR v_is_admin) THEN
    RAISE EXCEPTION 'Not authorized to update payment status' USING ERRCODE = '42501';
  END IF;

  IF NOT (v_is_seller OR v_is_admin) THEN
    IF NOT (v_order.payment_status = 'UNPAID' AND p_payment_status = 'PENDING_VERIFICATION') THEN
      RAISE EXCEPTION 'Buyers may only flag an unpaid order as PENDING_VERIFICATION'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.orders
  SET payment_status = p_payment_status
  WHERE id = p_order_id
  RETURNING updated_at INTO v_updated_at;

  RETURN jsonb_build_object(
    'id', v_order.id,
    'payment_status', p_payment_status,
    'updated_at', v_updated_at
  );
END;
$$;

-- 5.6 get_user_reorder_baskets
CREATE OR REPLACE FUNCTION public.get_user_reorder_baskets(
  p_town_id UUID,
  p_limit INT DEFAULT 3
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_buyer_id UUID;
  v_result JSONB;
BEGIN
  v_buyer_id := auth.uid();
  IF v_buyer_id IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  WITH recent_orders AS (
    SELECT
      o.id AS order_id,
      o.order_number,
      o.updated_at AS delivered_at,
      o.shop_id,
      s.name AS shop_name,
      s.slug AS shop_slug,
      s.is_open AS shop_is_open,
      s.phone_whatsapp AS shop_phone_whatsapp,
      s.upi_id AS shop_upi_id,
      s.min_order_paise AS shop_min_order_paise,
      COALESCE(s.delivery_fee_paise, t.default_delivery_fee_paise) AS shop_delivery_fee_paise
    FROM public.orders o
    JOIN public.shops s ON s.id = o.shop_id AND s.town_id = o.town_id
    JOIN public.towns t ON t.id = o.town_id
    WHERE o.buyer_id = v_buyer_id
      AND o.town_id = p_town_id
      AND o.status = 'DELIVERED'
      AND s.deleted_at IS NULL
    ORDER BY o.created_at DESC
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 3), 10))
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'order_id', ro.order_id,
        'order_number', ro.order_number,
        'delivered_at', ro.delivered_at,
        'shop_id', ro.shop_id,
        'shop_name', ro.shop_name,
        'shop_slug', ro.shop_slug,
        'shop_is_open', ro.shop_is_open,
        'shop_phone_whatsapp', ro.shop_phone_whatsapp,
        'shop_upi_id', ro.shop_upi_id,
        'shop_min_order_paise', ro.shop_min_order_paise,
        'shop_delivery_fee_paise', ro.shop_delivery_fee_paise,
        'items', (
          SELECT COALESCE(
            jsonb_agg(
              jsonb_build_object(
                'listing_id', oi.listing_id,
                'title', COALESCE(l.title, oi.title_snapshot),
                'listing_type', COALESCE(l.listing_type, oi.listing_type),
                'qty', oi.qty,
                'old_unit_price_paise', oi.unit_price_paise,
                'current_price_paise', COALESCE(l.price_paise, oi.unit_price_paise),
                'unit_label', COALESCE(l.unit_label, '1 unit'),
                'image_url', l.image_url,
                'stock_qty', COALESCE(l.stock_qty, 0),
                'is_available', (
                  l.id IS NOT NULL
                  AND l.deleted_at IS NULL
                  AND l.is_available = true
                  AND (l.listing_type = 'SERVICE' OR l.stock_qty >= oi.qty)
                )
              )
              ORDER BY oi.id ASC
            ),
            '[]'::jsonb
          )
          FROM public.order_items oi
          LEFT JOIN public.listings l ON l.id = oi.listing_id
          WHERE oi.order_id = ro.order_id
        ),
        'can_reorder_all', (
          ro.shop_is_open
          AND NOT EXISTS (
            SELECT 1
            FROM public.order_items oi
            LEFT JOIN public.listings l ON l.id = oi.listing_id
            WHERE oi.order_id = ro.order_id
              AND (
                l.id IS NULL
                OR l.deleted_at IS NOT NULL
                OR l.is_available = false
                OR (l.listing_type = 'PRODUCT' AND l.stock_qty < oi.qty)
              )
          )
        )
      )
      ORDER BY ro.delivered_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM recent_orders ro;

  RETURN v_result;
END;
$$;

-- 5.7 get_town_analytics_summary (Admin Dashboard basic analytics)
CREATE OR REPLACE FUNCTION public.get_town_analytics_summary(p_town_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_town_admin(p_town_id) THEN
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

-- 6. Permissions (Explicit GRANTs + RLS on all tables)
GRANT USAGE ON SCHEMA public TO anon, authenticated;

GRANT SELECT ON TABLE public.shops TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.shops TO authenticated;

GRANT SELECT ON TABLE public.listings TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.listings TO authenticated;

GRANT SELECT ON TABLE public.reviews TO anon, authenticated;
GRANT INSERT, UPDATE ON TABLE public.reviews TO authenticated;

GRANT SELECT, UPDATE ON TABLE public.profiles TO authenticated;
GRANT SELECT ON TABLE public.town_admins TO authenticated;
GRANT SELECT ON TABLE public.town_waitlist TO authenticated;
GRANT UPDATE ON TABLE public.towns TO authenticated;
GRANT ALL ON TABLE public.feature_flags TO authenticated;

GRANT SELECT ON TABLE public.orders TO authenticated;
GRANT SELECT ON TABLE public.order_items TO authenticated;
GRANT SELECT ON TABLE public.order_status_history TO authenticated;
GRANT SELECT, INSERT ON TABLE public.order_messages TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.push_tokens TO authenticated;

GRANT INSERT ON TABLE public.analytics_events TO anon, authenticated;
GRANT SELECT ON TABLE public.analytics_events TO authenticated;

GRANT EXECUTE ON FUNCTION public.is_super_admin() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_town_admin(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_nearby_listings(UUID, DOUBLE PRECISION, DOUBLE PRECISION, INT, public.listing_type, TEXT, TEXT, INT, INT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_nearby_shops(UUID, DOUBLE PRECISION, DOUBLE PRECISION, INT, TEXT, public.shop_kind, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_atomic(UUID, UUID, JSONB, public.payment_method, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transition_order_status(UUID, public.order_status, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_order_payment_status(UUID, public.payment_status) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_reorder_baskets(UUID, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_town_analytics_summary(UUID) TO authenticated;

-- Enable RLS
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.town_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;

-- Policies
DROP POLICY IF EXISTS towns_update_town_admin ON public.towns;
CREATE POLICY towns_update_town_admin ON public.towns
  FOR UPDATE TO authenticated
  USING (public.is_town_admin(id))
  WITH CHECK (public.is_town_admin(id));

DROP POLICY IF EXISTS town_waitlist_select_admin ON public.town_waitlist;
CREATE POLICY town_waitlist_select_admin ON public.town_waitlist
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (SELECT 1 FROM public.town_admins ta WHERE ta.user_id = auth.uid())
  );

DROP POLICY IF EXISTS feature_flags_manage_admin ON public.feature_flags;
CREATE POLICY feature_flags_manage_admin ON public.feature_flags
  FOR ALL TO authenticated
  USING (public.is_super_admin() OR (town_id IS NOT NULL AND public.is_town_admin(town_id)))
  WITH CHECK (public.is_super_admin() OR (town_id IS NOT NULL AND public.is_town_admin(town_id)));

DROP POLICY IF EXISTS profiles_select_self_or_admin ON public.profiles;
CREATE POLICY profiles_select_self_or_admin ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_super_admin());

DROP POLICY IF EXISTS profiles_update_self ON public.profiles;
CREATE POLICY profiles_update_self ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_super_admin())
  WITH CHECK (
    public.is_super_admin()
    OR (id = auth.uid() AND role <> 'SUPER_ADMIN')
  );

DROP POLICY IF EXISTS town_admins_select_own_or_admin ON public.town_admins;
CREATE POLICY town_admins_select_own_or_admin ON public.town_admins
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_town_admin(town_id));

DROP POLICY IF EXISTS shops_select_public_or_owner_admin ON public.shops;
CREATE POLICY shops_select_public_or_owner_admin ON public.shops
  FOR SELECT TO anon, authenticated
  USING (deleted_at IS NULL OR owner_id = auth.uid() OR public.is_town_admin(town_id));

DROP POLICY IF EXISTS shops_insert_owner ON public.shops;
CREATE POLICY shops_insert_owner ON public.shops
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND owner_id = auth.uid()
    AND is_verified = false
    AND is_featured = false
  );

DROP POLICY IF EXISTS shops_update_owner_or_admin ON public.shops;
CREATE POLICY shops_update_owner_or_admin ON public.shops
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid() OR public.is_town_admin(town_id))
  WITH CHECK (owner_id = auth.uid() OR public.is_town_admin(town_id));

DROP POLICY IF EXISTS shops_delete_owner_or_admin ON public.shops;
CREATE POLICY shops_delete_owner_or_admin ON public.shops
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid() OR public.is_town_admin(town_id));

DROP POLICY IF EXISTS listings_select_public_or_owner_admin ON public.listings;
CREATE POLICY listings_select_public_or_owner_admin ON public.listings
  FOR SELECT TO anon, authenticated
  USING (
    (deleted_at IS NULL AND is_available = true)
    OR EXISTS (SELECT 1 FROM public.shops s WHERE s.id = listings.shop_id AND s.owner_id = auth.uid())
    OR public.is_town_admin(town_id)
  );

DROP POLICY IF EXISTS listings_insert_owner_or_admin ON public.listings;
CREATE POLICY listings_insert_owner_or_admin ON public.listings
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      is_featured = false
      AND EXISTS (
        SELECT 1 FROM public.shops s
        WHERE s.id = listings.shop_id
          AND s.town_id = listings.town_id
          AND s.owner_id = auth.uid()
          AND s.deleted_at IS NULL
      )
    )
    OR public.is_town_admin(town_id)
  );

DROP POLICY IF EXISTS listings_update_owner_or_admin ON public.listings;
CREATE POLICY listings_update_owner_or_admin ON public.listings
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = listings.shop_id AND s.town_id = listings.town_id AND s.owner_id = auth.uid()
    )
    OR public.is_town_admin(town_id)
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = listings.shop_id AND s.town_id = listings.town_id AND s.owner_id = auth.uid()
    )
    OR public.is_town_admin(town_id)
  );

DROP POLICY IF EXISTS listings_delete_owner_or_admin ON public.listings;
CREATE POLICY listings_delete_owner_or_admin ON public.listings
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = listings.shop_id AND s.town_id = listings.town_id AND s.owner_id = auth.uid()
    )
    OR public.is_town_admin(town_id)
  );

DROP POLICY IF EXISTS orders_select_participants_or_admin ON public.orders;
CREATE POLICY orders_select_participants_or_admin ON public.orders
  FOR SELECT TO authenticated
  USING (
    buyer_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.shops s WHERE s.id = orders.shop_id AND s.owner_id = auth.uid())
    OR public.is_town_admin(town_id)
  );

DROP POLICY IF EXISTS order_items_select_participants_or_admin ON public.order_items;
CREATE POLICY order_items_select_participants_or_admin ON public.order_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      LEFT JOIN public.shops s ON s.id = o.shop_id
      WHERE o.id = order_items.order_id
        AND (o.buyer_id = auth.uid() OR s.owner_id = auth.uid() OR public.is_town_admin(o.town_id))
    )
  );

DROP POLICY IF EXISTS order_status_history_select_participants_or_admin ON public.order_status_history;
CREATE POLICY order_status_history_select_participants_or_admin ON public.order_status_history
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      LEFT JOIN public.shops s ON s.id = o.shop_id
      WHERE o.id = order_status_history.order_id
        AND (o.buyer_id = auth.uid() OR s.owner_id = auth.uid() OR public.is_town_admin(o.town_id))
    )
  );

DROP POLICY IF EXISTS order_messages_select_participants ON public.order_messages;
CREATE POLICY order_messages_select_participants ON public.order_messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      LEFT JOIN public.shops s ON s.id = o.shop_id
      WHERE o.id = order_messages.order_id
        AND (o.buyer_id = auth.uid() OR s.owner_id = auth.uid() OR public.is_town_admin(o.town_id))
    )
  );

DROP POLICY IF EXISTS order_messages_insert_participants ON public.order_messages;
CREATE POLICY order_messages_insert_participants ON public.order_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.orders o
      LEFT JOIN public.shops s ON s.id = o.shop_id
      WHERE o.id = order_messages.order_id
        AND (o.buyer_id = auth.uid() OR s.owner_id = auth.uid() OR public.is_town_admin(o.town_id))
    )
  );

DROP POLICY IF EXISTS reviews_select_public ON public.reviews;
CREATE POLICY reviews_select_public ON public.reviews
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS reviews_insert_verified_buyer ON public.reviews;
CREATE POLICY reviews_insert_verified_buyer ON public.reviews
  FOR INSERT TO authenticated
  WITH CHECK (
    buyer_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = reviews.order_id
        AND o.buyer_id = auth.uid()
        AND o.shop_id = reviews.shop_id
        AND o.town_id = reviews.town_id
        AND o.status = 'DELIVERED'
    )
  );

DROP POLICY IF EXISTS reviews_update_own ON public.reviews;
CREATE POLICY reviews_update_own ON public.reviews
  FOR UPDATE TO authenticated
  USING (buyer_id = auth.uid())
  WITH CHECK (buyer_id = auth.uid());

DROP POLICY IF EXISTS push_tokens_manage_own ON public.push_tokens;
CREATE POLICY push_tokens_manage_own ON public.push_tokens
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS analytics_events_insert_self_or_anon ON public.analytics_events;
CREATE POLICY analytics_events_insert_self_or_anon ON public.analytics_events
  FOR INSERT TO anon, authenticated
  WITH CHECK (user_id IS NULL OR user_id = auth.uid());

DROP POLICY IF EXISTS analytics_events_select_admin ON public.analytics_events;
CREATE POLICY analytics_events_select_admin ON public.analytics_events
  FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (town_id IS NOT NULL AND public.is_town_admin(town_id)));

-- 7. Supabase Storage Bucket ('marketplace-media') & Policies
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'marketplace-media',
  'marketplace-media',
  true,
  524288,
  ARRAY['image/webp', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS marketplace_media_public_read ON storage.objects;
CREATE POLICY marketplace_media_public_read ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'marketplace-media');

DROP POLICY IF EXISTS marketplace_media_user_upload ON storage.objects;
CREATE POLICY marketplace_media_user_upload ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'marketplace-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS marketplace_media_user_update ON storage.objects;
CREATE POLICY marketplace_media_user_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'marketplace-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS marketplace_media_user_delete ON storage.objects;
CREATE POLICY marketplace_media_user_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'marketplace-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- 8. Supabase Realtime Publication
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'orders'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'order_status_history'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.order_status_history;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'order_messages'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.order_messages;
    END IF;
  END IF;
END
$$;
