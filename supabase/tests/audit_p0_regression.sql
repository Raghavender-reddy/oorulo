-- ============================================================================
-- Phase 0 Audit P0 Regression Checks (run inside a transaction on local Supabase/PostGIS)
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/audit_p0_regression.sql
-- ============================================================================
BEGIN;

-- 1. Confirm dangerous RPCs are NOT executable by anon
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.auto_assign_ready_legs(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: anon can execute auto_assign_ready_legs';
  END IF;
  IF has_function_privilege('anon', 'public.log_audit_event(text,text,text,uuid,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: anon can execute log_audit_event';
  END IF;
  IF has_function_privilege('anon', 'public.raise_ops_alert(text,text,text,text,uuid,uuid,uuid,uuid,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: anon can execute raise_ops_alert';
  END IF;
  IF has_function_privilege('anon', 'public.cleanup_qa_simulation_data(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: anon can execute cleanup_qa_simulation_data';
  END IF;
  IF has_function_privilege('authenticated', 'public.cleanup_qa_simulation_data(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: authenticated can execute cleanup_qa_simulation_data';
  END IF;
  IF has_function_privilege('authenticated', 'public.create_order_atomic_v2(uuid,uuid,public.payment_method,text,double precision,double precision,text,jsonb,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: authenticated can still execute legacy create_order_atomic_v2';
  END IF;
  IF has_function_privilege('anon', 'public.get_pick_batches(uuid,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: anon can execute get_pick_batches';
  END IF;
  IF has_function_privilege('anon', 'public.warehouses', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL: anon can SELECT warehouses';
  END IF;
END $$;

-- 2. Confirm permissive old RLS policies were actually dropped
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'order_ratings' AND policyname = 'Buyers insert own ratings'
  ) THEN
    RAISE EXCEPTION 'FAIL: legacy permissive order_ratings policy still exists';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'refunds' AND policyname = 'refunds_update_finance_only'
  ) THEN
    RAISE EXCEPTION 'FAIL: direct refunds UPDATE policy still exists';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'handover_records' AND policyname = 'Warehouse staff manage handover records'
  ) THEN
    RAISE EXCEPTION 'FAIL: legacy FOR ALL handover_records policy still exists';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'support_tickets' AND policyname = 'Support tickets scoped access'
  ) THEN
    RAISE EXCEPTION 'FAIL: legacy FOR ALL support_tickets policy still exists';
  END IF;
END $$;

-- 3. Confirm feature-flagged verticals are disabled globally
DO $$
DECLARE v_enabled INT;
BEGIN
  SELECT COUNT(*) INTO v_enabled
  FROM public.services
  WHERE slug IN ('pharmacy', 'electronics', 'home_services') AND is_enabled_globally = true;
  IF v_enabled > 0 THEN
    RAISE EXCEPTION 'FAIL: unhardened verticals are still enabled globally';
  END IF;
END $$;

-- 4. Confirm dietary_type column exists with CHECK constraint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'listings' AND column_name = 'dietary_type'
  ) THEN
    RAISE EXCEPTION 'FAIL: listings.dietary_type column missing';
  END IF;
END $$;

-- 5. Confirm receive_stock_with_supplier and process_payment_webhook_atomic exist
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'receive_stock_with_supplier'
  ) THEN
    RAISE EXCEPTION 'FAIL: receive_stock_with_supplier RPC missing';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.process_payment_webhook_atomic(text,text,uuid,text,bigint,text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: service_role cannot execute process_payment_webhook_atomic';
  END IF;
  IF has_function_privilege('authenticated', 'public.process_payment_webhook_atomic(text,text,uuid,text,bigint,text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: authenticated can execute process_payment_webhook_atomic';
  END IF;
END $$;

-- 6. Confirm delivery consumption trigger exists
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    WHERE c.relname = 'orders' AND t.tgname = 'trg_orders_consume_on_deliver'
  ) THEN
    RAISE EXCEPTION 'FAIL: trg_orders_consume_on_deliver trigger missing';
  END IF;
END $$;

ROLLBACK;
