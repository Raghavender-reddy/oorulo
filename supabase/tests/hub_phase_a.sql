-- ============================================================================
-- hub_phase_a.sql — smoke + RLS checks for migration 014 (hub model, Phase A)
--
-- Run against a local Supabase database that has migrations 001–014 applied:
--   psql "$DATABASE_URL" -f supabase/tests/hub_phase_a.sql
--
-- Every check runs inside one transaction that is rolled back, so the seed data
-- is untouched. Any failed assertion raises and stops the script.
-- ============================================================================
\set ON_ERROR_STOP on

BEGIN;

DO $$
DECLARE
  v_town UUID := 'a1000000-0000-4000-8000-000000000004'; -- Makthal
  v_hub  UUID;
  v_result JSONB;
BEGIN
  SELECT id INTO v_hub
  FROM public.shops
  WHERE town_id = v_town AND is_hub = true;

  IF v_hub IS NULL THEN
    RAISE EXCEPTION 'Phase A seed missing: no hub shop for Makthal';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.warehouses
    WHERE town_id = v_town AND hub_shop_id = v_hub AND is_operational = true
  ) THEN
    RAISE EXCEPTION 'Phase A seed missing: hub warehouse not linked';
  END IF;

  -- Make the hub open for the duration of the checks so hours never mask the
  -- radius/pause assertions. The transaction rollback restores the seed.
  UPDATE public.shops
  SET is_open = true, opens_at = '00:00', closes_at = '23:59:59'
  WHERE id = v_hub;

  -- 1. Town centre is eligible.
  v_result := public.check_eligibility(16.5011, 77.5133, 10, v_town);
  IF (v_result->>'eligible')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'hub centre should be eligible, got %', v_result;
  END IF;
  IF (v_result->>'hub_shop_id')::uuid <> v_hub THEN
    RAISE EXCEPTION 'eligibility resolved the wrong hub: %', v_result;
  END IF;

  -- 2. Far away is outside the hub's own radius.
  v_result := public.check_eligibility(16.6000, 77.6000, 10, v_town);
  IF (v_result->>'reason') IS DISTINCT FROM 'outside_area' THEN
    RAISE EXCEPTION 'far point should be outside_area, got %', v_result;
  END IF;

  -- 3. A weak GPS fix is reported before area checks.
  v_result := public.check_eligibility(16.5011, 77.5133, 250, v_town);
  IF (v_result->>'reason') IS DISTINCT FROM 'weak_fix' THEN
    RAISE EXCEPTION 'weak fix should be weak_fix, got %', v_result;
  END IF;

  -- 4. Paused hubs report paused, not no_hub (hub is resolved without is_open).
  UPDATE public.shops SET is_open = false WHERE id = v_hub;
  v_result := public.check_eligibility(16.5011, 77.5133, 10, v_town);
  IF (v_result->>'reason') IS DISTINCT FROM 'paused' THEN
    RAISE EXCEPTION 'paused hub should be paused, got %', v_result;
  END IF;
  UPDATE public.shops SET is_open = true WHERE id = v_hub;
END;
$$;

-- 5. Exactly one hub shop per town.
DO $$
DECLARE
  v_town UUID := 'a1000000-0000-4000-8000-000000000004';
  v_owner UUID;
BEGIN
  SELECT owner_id INTO v_owner
  FROM public.shops
  WHERE town_id = v_town AND is_hub = true;

  BEGIN
    INSERT INTO public.shops (
      owner_id, town_id, name, slug, shop_kind, category, description,
      phone_whatsapp, address_line, location, is_hub
    ) VALUES (
      v_owner, v_town, 'Second Hub', 'second-hub-should-fail', 'RETAIL', 'Test',
      'test', '919999999999', 'Test', ST_SetSRID(ST_MakePoint(77.51, 16.50), 4326)::geography,
      true
    );
    RAISE EXCEPTION 'second hub shop insert unexpectedly succeeded';
  EXCEPTION WHEN unique_violation THEN
    NULL; -- expected: one_hub_shop_per_town
  END;
END;
$$;

-- 6. Anonymous callers cannot place orders (SECURITY DEFINER still checks auth.uid).
DO $$
BEGIN
  BEGIN
    PERFORM public.create_order_v3(
      'a1000000-0000-4000-8000-000000000004', 'COD',
      16.5011, 77.5133, 10, 16.5011, 77.5133,
      '12-4 Main Bazar, Makthal', '9848011101', '[]'::jsonb
    );
    RAISE EXCEPTION 'unauthenticated create_order_v3 unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL; -- expected
  END;
END;
$$;

-- 7. Eligibility rejections use the reserved SQLSTATEs.
SET LOCAL role authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"b1000000-0000-4000-8000-0000000000f4","role":"authenticated"}',
  true
);

DO $$
BEGIN
  -- Weak fix -> P0019.
  BEGIN
    PERFORM public.create_order_v3(
      'a1000000-0000-4000-8000-000000000004', 'COD',
      16.5011, 77.5133, 250, 16.5011, 77.5133,
      '12-4 Main Bazar, Makthal', '9848011101', '[]'::jsonb
    );
    RAISE EXCEPTION 'weak fix should be rejected';
  EXCEPTION WHEN SQLSTATE 'P0019' THEN
    NULL;
  END;

  -- Outside radius -> P0016.
  BEGIN
    PERFORM public.create_order_v3(
      'a1000000-0000-4000-8000-000000000004', 'COD',
      16.6000, 77.6000, 10, 16.6000, 77.6000,
      'Far away', '9848011101', '[]'::jsonb
    );
    RAISE EXCEPTION 'outside area should be rejected';
  EXCEPTION WHEN SQLSTATE 'P0016' THEN
    NULL;
  END;

  -- Unknown town -> P0020.
  BEGIN
    PERFORM public.create_order_v3(
      'ffffffff-ffff-4fff-8fff-ffffffffffff', 'COD',
      16.5011, 77.5133, 10, 16.5011, 77.5133,
      '12-4 Main Bazar, Makthal', '9848011101', '[]'::jsonb
    );
    RAISE EXCEPTION 'town without a hub should be rejected';
  EXCEPTION WHEN SQLSTATE 'P0020' THEN
    NULL;
  END;
END;
$$;

RESET role;

-- 8. Rider location reporting is scoped to the assigned partner.
DO $$
DECLARE
  v_run UUID;
  v_other UUID;
BEGIN
  SELECT dr.id INTO v_run
  FROM public.delivery_runs dr
  WHERE dr.delivery_partner_id IN (
    SELECT id FROM public.delivery_partners WHERE user_id <> auth.uid()
  )
  LIMIT 1;

  IF v_run IS NULL THEN
    RAISE NOTICE 'No delivery run available; skipping rider-scope check';
    RETURN;
  END IF;

  BEGIN
    PERFORM public.report_rider_location(v_run, 16.50, 77.51, 10, now());
    RAISE EXCEPTION 'rider location report for another partner unexpectedly succeeded';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    NULL; -- expected
  END;
END;
$$;

ROLLBACK;

\echo 'hub_phase_a: all checks passed'
