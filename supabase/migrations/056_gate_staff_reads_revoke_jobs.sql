-- Stock/pick/to-buy reads are staff-only; cron-style jobs are not callable from the API.
DO $$
DECLARE r record; d text;
BEGIN
  FOR r IN SELECT oid FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname IN ('get_pick_batches','get_to_buy_list','get_expiring_batches')
  LOOP
    d := pg_get_functiondef(r.oid);
    IF d NOT LIKE '%can_manage_orders()%' THEN
      d := regexp_replace(d, 'WHERE ', 'WHERE (public.can_manage_catalog() OR public.can_manage_orders()) AND ', '');
      EXECUTE d;
    END IF;
  END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION public.run_map_retention() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.run_ops_tick() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.expire_stale_substitutions(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.recalculate_order_totals(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_map_retention(), public.run_ops_tick(), public.expire_stale_substitutions(uuid), public.recalculate_order_totals(uuid) TO service_role;
