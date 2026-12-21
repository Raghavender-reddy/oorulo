-- REQ-16: store rules saved with server checks and an audit row; close or open the store.

CREATE OR REPLACE FUNCTION public.can_manage_rules()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_super_admin() OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','OPERATIONS_MANAGER']);
$$;
GRANT EXECUTE ON FUNCTION public.can_manage_rules() TO authenticated;

-- p_rules keys: service_start_ist, service_end_ist (HH:MM), service_radius_meters, delivery_fee_paise,
-- min_order_paise, restaurant_sla_seconds, cod_enabled, upi_enabled, auto_assign_riders.
CREATE OR REPLACE FUNCTION public.save_platform_rules(p_rules JSONB)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_start TIME;
  v_end TIME;
  v_radius INT;
  v_fee BIGINT;
  v_min BIGINT;
  v_sla INT;
BEGIN
  IF NOT public.can_manage_rules() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  v_start := (p_rules->>'service_start_ist')::time;
  v_end := (p_rules->>'service_end_ist')::time;
  v_radius := (p_rules->>'service_radius_meters')::int;
  v_fee := (p_rules->>'delivery_fee_paise')::bigint;
  v_min := (p_rules->>'min_order_paise')::bigint;
  v_sla := (p_rules->>'restaurant_sla_seconds')::int;

  IF v_start IS NULL OR v_end IS NULL OR v_end <= v_start THEN
    RAISE EXCEPTION 'Closing time must be after opening time' USING ERRCODE = 'P0040';
  END IF;
  IF v_radius IS NULL OR v_radius <= 0 OR v_radius > 50000 THEN
    RAISE EXCEPTION 'Delivery radius must be above 0 and at most 50 km' USING ERRCODE = 'P0041';
  END IF;
  IF v_fee IS NULL OR v_fee < 0 THEN
    RAISE EXCEPTION 'Delivery fee cannot be negative' USING ERRCODE = 'P0042';
  END IF;
  IF v_min IS NULL OR v_min < 0 THEN
    RAISE EXCEPTION 'Minimum order cannot be negative' USING ERRCODE = 'P0043';
  END IF;
  IF v_sla IS NULL OR v_sla < 30 OR v_sla > 3600 THEN
    RAISE EXCEPTION 'Restaurant accept time must be between 30 seconds and 60 minutes' USING ERRCODE = 'P0044';
  END IF;

  INSERT INTO public.platform_settings (key, value, updated_by) VALUES
    ('service_start_ist', to_jsonb(to_char(v_start, 'HH24:MI')), auth.uid()),
    ('service_end_ist', to_jsonb(to_char(v_end, 'HH24:MI')), auth.uid()),
    ('service_radius_meters', to_jsonb(v_radius), auth.uid()),
    ('delivery_fee_paise', to_jsonb(v_fee), auth.uid()),
    ('min_order_paise', to_jsonb(v_min), auth.uid()),
    ('restaurant_sla_seconds', to_jsonb(v_sla), auth.uid()),
    ('cod_enabled', to_jsonb(COALESCE((p_rules->>'cod_enabled')::boolean, true)), auth.uid()),
    ('upi_enabled', to_jsonb(COALESCE((p_rules->>'upi_enabled')::boolean, true)), auth.uid()),
    ('auto_assign_riders', to_jsonb(COALESCE((p_rules->>'auto_assign_riders')::boolean, false)), auth.uid()),
    ('auto_assign_enabled', to_jsonb(COALESCE((p_rules->>'auto_assign_riders')::boolean, false)), auth.uid())
  ON CONFLICT (key) DO UPDATE
    SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now();

  -- The order check also reads the hub's own opening hours, so keep them in step.
  UPDATE public.shops SET opens_at = v_start, closes_at = v_end WHERE is_hub = true;

  PERFORM public.log_audit_event('UPDATE_PLATFORM_RULES', 'platform_setting', 'rules', NULL, p_rules);
END;
$$;
GRANT EXECUTE ON FUNCTION public.save_platform_rules(JSONB) TO authenticated;

-- Close the store early or for the day, or open it again. Customers see it on their next refresh.
CREATE OR REPLACE FUNCTION public.set_store_open(p_open BOOLEAN, p_town_id UUID DEFAULT NULL, p_reason TEXT DEFAULT NULL)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_count INT;
BEGIN
  IF NOT public.can_manage_rules() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  UPDATE public.shops SET is_open = p_open
   WHERE is_hub = true AND (p_town_id IS NULL OR town_id = p_town_id);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  PERFORM public.log_audit_event(
    CASE WHEN p_open THEN 'STORE_OPENED' ELSE 'STORE_CLOSED' END, 'shop', 'hub', p_town_id,
    jsonb_build_object('reason', p_reason)
  );
  RETURN v_count;
END;
$$;
GRANT EXECUTE ON FUNCTION public.set_store_open(BOOLEAN, UUID, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
