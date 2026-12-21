-- Server-side timer: restaurant reply-time alerts and automatic rider assignment run every minute,
-- with nobody needing to keep the admin screen open. Needs the pg_cron extension.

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
  -- A signed-in person must be staff. The scheduled job has no signed-in person and is allowed.
  IF auth.uid() IS NOT NULL
     AND NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'DELIVERY_SUPERVISOR']) THEN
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

CREATE OR REPLACE FUNCTION public.run_ops_tick()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_auto BOOLEAN := false;
  v_assigned INT := 0;
BEGIN
  PERFORM public.scan_ops_alerts(NULL);

  SELECT COALESCE(
           (SELECT (value #>> '{}')::boolean FROM public.platform_settings WHERE key = 'auto_assign_riders'),
           (SELECT (value #>> '{}')::boolean FROM public.platform_settings WHERE key = 'auto_assign_enabled'),
           false)
    INTO v_auto;

  IF v_auto THEN
    v_assigned := public.auto_assign_ready_legs(NULL);
  END IF;
  RETURN jsonb_build_object('auto_assign', v_auto, 'assigned', v_assigned);
END;
$$;
REVOKE ALL ON FUNCTION public.run_ops_tick() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Could not enable pg_cron: %', SQLERRM;
  END;
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'oorulo-ops-tick';
    PERFORM cron.schedule('oorulo-ops-tick', '* * * * *', 'SELECT public.run_ops_tick();');
    RAISE NOTICE 'Scheduled oorulo-ops-tick every minute';
  ELSE
    RAISE NOTICE 'pg_cron is not enabled. Enable it in Database > Extensions, then run this file again.';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Scheduling skipped: %', SQLERRM;
END;
$$;

NOTIFY pgrst, 'reload schema';
