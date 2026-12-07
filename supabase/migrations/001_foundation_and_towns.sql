-- ============================================================================
-- 001_foundation_and_towns.sql
-- Feature 1: Foundation, Multi-Town Schema, Geo-Resolution RPC & RLS
-- ============================================================================

-- 1. Extensions
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 2. Shared updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- 3. Tables

-- 3.1 towns
CREATE TABLE IF NOT EXISTS public.towns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  state TEXT NOT NULL,
  center GEOGRAPHY(Point, 4326) NOT NULL,
  service_radius_meters INT NOT NULL DEFAULT 15000 CHECK (service_radius_meters > 0),
  default_search_radius_meters INT NOT NULL DEFAULT 10000 CHECK (default_search_radius_meters > 0),
  default_delivery_fee_paise BIGINT NOT NULL DEFAULT 0 CHECK (default_delivery_fee_paise >= 0),
  free_delivery_above_paise BIGINT NOT NULL DEFAULT 0 CHECK (free_delivery_above_paise >= 0),
  commission_bps INT NOT NULL DEFAULT 0 CHECK (commission_bps BETWEEN 0 AND 5000),
  enabled_categories TEXT[] NOT NULL DEFAULT ARRAY[
    'Groceries',
    'Food',
    'Pharmacy',
    'Electronics',
    'Home Services',
    'Repairs'
  ],
  is_launched BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_towns_center_gist
  ON public.towns USING GIST (center);

CREATE INDEX IF NOT EXISTS idx_towns_launched_slug
  ON public.towns (is_launched, slug);

DROP TRIGGER IF EXISTS trg_towns_updated_at ON public.towns;
CREATE TRIGGER trg_towns_updated_at
  BEFORE UPDATE ON public.towns
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3.2 town_waitlist
CREATE TABLE IF NOT EXISTS public.town_waitlist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_town_name TEXT NOT NULL,
  state TEXT,
  location GEOGRAPHY(Point, 4326),
  contact_handle TEXT NOT NULL,
  interest_type TEXT CHECK (interest_type IN ('BUYER', 'SHOP_OWNER', 'RIDER')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3.3 feature_flags
CREATE TABLE IF NOT EXISTS public.feature_flags (
  key TEXT NOT NULL,
  town_id UUID NULL REFERENCES public.towns(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (key, town_id)
);

DROP TRIGGER IF EXISTS trg_feature_flags_updated_at ON public.feature_flags;
CREATE TRIGGER trg_feature_flags_updated_at
  BEFORE UPDATE ON public.feature_flags
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Row-Level Security (RLS) & Table Grants
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON TABLE public.towns TO anon, authenticated;
GRANT SELECT ON TABLE public.feature_flags TO anon, authenticated;
GRANT INSERT ON TABLE public.town_waitlist TO anon, authenticated;

ALTER TABLE public.towns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.town_waitlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS towns_select_public ON public.towns;
CREATE POLICY towns_select_public
  ON public.towns
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS feature_flags_select_public ON public.feature_flags;
CREATE POLICY feature_flags_select_public
  ON public.feature_flags
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS town_waitlist_insert_public ON public.town_waitlist;
CREATE POLICY town_waitlist_insert_public
  ON public.town_waitlist
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

-- 5. Geo-Resolution RPC: resolve_nearest_town
CREATE OR REPLACE FUNCTION public.resolve_nearest_town(
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_point GEOGRAPHY;
  v_town JSONB;
  v_distance_km DOUBLE PRECISION;
  v_all_towns JSONB;
BEGIN
  IF p_lat IS NULL OR p_lng IS NULL
     OR p_lat < -90 OR p_lat > 90
     OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'Invalid latitude/longitude coordinates' USING ERRCODE = '22023';
  END IF;

  v_point := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography;

  SELECT
    jsonb_build_object(
      'id', t.id,
      'name', t.name,
      'slug', t.slug,
      'state', t.state,
      'lat', ST_Y(t.center::geometry),
      'lng', ST_X(t.center::geometry),
      'service_radius_meters', t.service_radius_meters,
      'default_search_radius_meters', t.default_search_radius_meters,
      'default_delivery_fee_paise', t.default_delivery_fee_paise,
      'free_delivery_above_paise', t.free_delivery_above_paise,
      'commission_bps', t.commission_bps,
      'enabled_categories', t.enabled_categories,
      'is_launched', t.is_launched,
      'created_at', t.created_at,
      'updated_at', t.updated_at
    ),
    ROUND((ST_Distance(t.center, v_point) / 1000.0)::numeric, 2)::double precision
  INTO v_town, v_distance_km
  FROM public.towns t
  WHERE t.is_launched = true
    AND ST_DWithin(t.center, v_point, t.service_radius_meters)
  ORDER BY t.center <-> v_point
  LIMIT 1;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'slug', t.slug,
        'state', t.state,
        'lat', ST_Y(t.center::geometry),
        'lng', ST_X(t.center::geometry),
        'service_radius_meters', t.service_radius_meters,
        'default_search_radius_meters', t.default_search_radius_meters,
        'default_delivery_fee_paise', t.default_delivery_fee_paise,
        'free_delivery_above_paise', t.free_delivery_above_paise,
        'commission_bps', t.commission_bps,
        'enabled_categories', t.enabled_categories,
        'is_launched', t.is_launched,
        'created_at', t.created_at,
        'updated_at', t.updated_at
      )
      ORDER BY t.center <-> v_point
    ),
    '[]'::jsonb
  )
  INTO v_all_towns
  FROM public.towns t
  WHERE t.is_launched = true;

  RETURN jsonb_build_object(
    'matched', (v_town IS NOT NULL),
    'town', v_town,
    'distance_km', v_distance_km,
    'all_launched_towns', v_all_towns
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_nearest_town(DOUBLE PRECISION, DOUBLE PRECISION) TO anon, authenticated;
