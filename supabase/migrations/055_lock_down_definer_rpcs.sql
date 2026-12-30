-- Audit C-07/DB: SECURITY DEFINER functions were executable by anon. Only public catalogue reads
-- and role-check helpers stay open to guests; everything else needs a signed-in user.
DO $$
DECLARE r record;
  guest_ok text[] := ARRAY['category_product_counts','category_terms','check_eligibility','check_service_availability','estimate_fulfillment_eta','get_category_tree','get_home_visuals','get_nearby_listings','get_nearby_shops','get_store_location','get_storefront_grocery_catalog','get_town_warehouse_id','get_tracking_settings','live_offers','offer_discounts','resolve_nearest_town','search_products','st_estimatedextent','has_role','has_exact_role','is_super_admin','is_town_admin','can_manage_catalog','can_manage_orders','can_manage_rules','can_send_broadcast','get_push_public_key'];
  internal_only text[] := ARRAY['enqueue_notification','reserve_stock_atomic','release_stock_reservation_atomic','consume_reserved_stock_atomic'];
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure::text sig, p.proname
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.prosecdef AND p.prokind='f' AND p.prorettype<>'trigger'::regtype
      AND p.proname <> ALL(guest_ok)
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    IF r.proname = ANY(internal_only) THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', r.sig);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
    ELSE
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
    END IF;
  END LOOP;
END $$;
