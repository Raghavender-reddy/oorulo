-- Audit: privilege-escalation and money holes found in the live policies.
-- Based on the findings in branch fix/audit-p0-p1-remediation, rewritten against the live schema.
-- Service-role and SECURITY DEFINER functions (current_user = postgres) are never blocked by the guards.

-- 1. A signed-in user could change their own profiles.role (anything except SUPER_ADMIN).
CREATE OR REPLACE FUNCTION public.guard_profile_role()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role', 'supabase_admin') OR public.is_super_admin() THEN
    RETURN NEW;
  END IF;
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'You cannot change your account role' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_profile_role ON public.profiles;
CREATE TRIGGER trg_guard_profile_role BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_role();

-- 2. Shops: an owner could insert or flip their own shop to is_hub = true (orders are routed to the hub shop).
DROP POLICY IF EXISTS "shops_insert_owner" ON public.shops;
CREATE POLICY "shops_insert_owner" ON public.shops
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL AND owner_id = auth.uid()
    AND COALESCE(is_hub, false) = false
    AND COALESCE(is_verified, false) = false
    AND COALESCE(is_featured, false) = false
  );
CREATE OR REPLACE FUNCTION public.guard_shop_privileged_columns()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role', 'supabase_admin')
     OR public.is_super_admin() OR public.is_town_admin(OLD.town_id) THEN
    RETURN NEW;
  END IF;
  IF NEW.is_hub IS DISTINCT FROM OLD.is_hub
     OR NEW.is_verified IS DISTINCT FROM OLD.is_verified
     OR NEW.is_featured IS DISTINCT FROM OLD.is_featured
     OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
     OR NEW.town_id IS DISTINCT FROM OLD.town_id
     OR NEW.delivery_radius_meters IS DISTINCT FROM OLD.delivery_radius_meters THEN
    RAISE EXCEPTION 'Only an admin may change verified, hub, ownership, town or radius settings' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_shop_privileged_columns ON public.shops;
CREATE TRIGGER trg_guard_shop_privileged_columns BEFORE UPDATE ON public.shops
  FOR EACH ROW EXECUTE FUNCTION public.guard_shop_privileged_columns();

-- 3. Listings: partners cannot feature a listing or move it to another town or shop.
CREATE OR REPLACE FUNCTION public.guard_listing_privileged_columns()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role', 'supabase_admin')
     OR public.is_super_admin() OR public.is_town_admin(OLD.town_id) OR public.can_manage_catalog() THEN
    RETURN NEW;
  END IF;
  IF NEW.is_featured IS DISTINCT FROM OLD.is_featured
     OR NEW.town_id IS DISTINCT FROM OLD.town_id
     OR NEW.shop_id IS DISTINCT FROM OLD.shop_id THEN
    RAISE EXCEPTION 'Only an admin may change featured status, town or shop' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_listing_privileged_columns ON public.listings;
CREATE TRIGGER trg_guard_listing_privileged_columns BEFORE UPDATE ON public.listings
  FOR EACH ROW EXECUTE FUNCTION public.guard_listing_privileged_columns();

-- 4. Riders: a blocked rider cannot unblock themselves or move town.
CREATE OR REPLACE FUNCTION public.guard_delivery_partner_columns()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role', 'supabase_admin')
     OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'DELIVERY_SUPERVISOR']) THEN
    RETURN NEW;
  END IF;
  IF NEW.is_active IS DISTINCT FROM OLD.is_active
     OR NEW.town_id IS DISTINCT FROM OLD.town_id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.blocked_at IS DISTINCT FROM OLD.blocked_at
     OR NEW.blocked_reason IS DISTINCT FROM OLD.blocked_reason THEN
    RAISE EXCEPTION 'Only a delivery supervisor or admin can change rider status or town' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_delivery_partner_columns ON public.delivery_partners;
CREATE TRIGGER trg_guard_delivery_partner_columns BEFORE UPDATE ON public.delivery_partners
  FOR EACH ROW EXECUTE FUNCTION public.guard_delivery_partner_columns();

-- 5. Notifications: users read their own and mark them read; they cannot forge or edit alerts.
DROP POLICY IF EXISTS "Users manage own notifications" ON public.notifications;
DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
DROP POLICY IF EXISTS "notifications_admin_all" ON public.notifications;
CREATE POLICY "notifications_select_own" ON public.notifications
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN']));
CREATE POLICY "notifications_update_own" ON public.notifications
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "notifications_admin_all" ON public.notifications
  FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN']));
CREATE OR REPLACE FUNCTION public.guard_notification_update()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role', 'supabase_admin') OR public.is_super_admin() THEN
    RETURN NEW;
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.body IS DISTINCT FROM OLD.body OR NEW.notification_type IS DISTINCT FROM OLD.notification_type
     OR NEW.reference_id IS DISTINCT FROM OLD.reference_id THEN
    RAISE EXCEPTION 'Notifications are read-only except the read state' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_notification_update ON public.notifications;
CREATE TRIGGER trg_guard_notification_update BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.guard_notification_update();

-- 6. Refunds: customers could insert/update their own refund rows (self-approve, change amount).
--    Customers may only request; approval goes through approve_refund_atomic.
DROP POLICY IF EXISTS "Refunds scoped access" ON public.refunds;
DROP POLICY IF EXISTS "refunds_select_scoped" ON public.refunds;
DROP POLICY IF EXISTS "refunds_insert_requested_only" ON public.refunds;
DROP POLICY IF EXISTS "refunds_update_finance_only" ON public.refunds;
CREATE POLICY "refunds_select_scoped" ON public.refunds
  FOR SELECT TO authenticated
  USING (
    requested_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = refunds.order_id AND o.buyer_id = auth.uid())
    OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'FINANCE_MANAGER', 'CUSTOMER_SUPPORT', 'OPERATIONS_MANAGER'])
  );
CREATE POLICY "refunds_insert_requested_only" ON public.refunds
  FOR INSERT TO authenticated
  WITH CHECK (
    status = 'REQUESTED' AND approved_by IS NULL
    AND (
      (requested_by = auth.uid() AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = refunds.order_id AND o.buyer_id = auth.uid()))
      OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'FINANCE_MANAGER', 'CUSTOMER_SUPPORT'])
    )
  );

-- 7. Rating: only for your own delivered order.
DROP POLICY IF EXISTS "Buyers insert own ratings" ON public.order_ratings;
DROP POLICY IF EXISTS "order_ratings_buyer_insert" ON public.order_ratings;
CREATE POLICY "order_ratings_buyer_insert" ON public.order_ratings
  FOR INSERT TO authenticated
  WITH CHECK (
    buyer_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_ratings.order_id AND o.buyer_id = auth.uid() AND o.status = 'DELIVERED')
  );

-- 8. Support tickets: customers create and read their own; only staff update or resolve.
DROP POLICY IF EXISTS "Support tickets scoped access" ON public.support_tickets;
DROP POLICY IF EXISTS "support_tickets_select_scoped" ON public.support_tickets;
DROP POLICY IF EXISTS "support_tickets_insert_own" ON public.support_tickets;
DROP POLICY IF EXISTS "support_tickets_update_staff" ON public.support_tickets;
CREATE POLICY "support_tickets_select_scoped" ON public.support_tickets
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'CUSTOMER_SUPPORT', 'OPERATIONS_MANAGER', 'FINANCE_MANAGER']));
CREATE POLICY "support_tickets_insert_own" ON public.support_tickets
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND status = 'OPEN');
CREATE POLICY "support_tickets_update_staff" ON public.support_tickets
  FOR UPDATE TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'CUSTOMER_SUPPORT', 'OPERATIONS_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'CUSTOMER_SUPPORT', 'OPERATIONS_MANAGER']));
CREATE POLICY "support_tickets_delete_super_admin" ON public.support_tickets
  FOR DELETE TO authenticated USING (public.is_super_admin());

-- 9. Roles: an ADMIN could grant SUPER_ADMIN. Only a super admin grants global or SUPER_ADMIN roles;
--    a town ADMIN manages non-super roles inside their own town.
DROP POLICY IF EXISTS "Admins manage user roles" ON public.user_roles;
CREATE POLICY "Admins manage user roles" ON public.user_roles
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (town_id IS NOT NULL AND public.has_exact_role(ARRAY['ADMIN'], town_id)
        AND role_id NOT IN (SELECT id FROM public.roles WHERE code IN ('SUPER_ADMIN', 'ADMIN')))
  )
  WITH CHECK (
    public.is_super_admin()
    OR (town_id IS NOT NULL AND public.has_exact_role(ARRAY['ADMIN'], town_id)
        AND role_id NOT IN (SELECT id FROM public.roles WHERE code IN ('SUPER_ADMIN', 'ADMIN')))
  );

-- The guard triggers must run as the caller (SECURITY INVOKER). Under SECURITY DEFINER current_user is
-- always the function owner, so the "postgres/service_role may pass" check would let everyone through.
ALTER FUNCTION public.guard_profile_role() SECURITY INVOKER;
ALTER FUNCTION public.guard_shop_privileged_columns() SECURITY INVOKER;
ALTER FUNCTION public.guard_listing_privileged_columns() SECURITY INVOKER;
ALTER FUNCTION public.guard_delivery_partner_columns() SECURITY INVOKER;
ALTER FUNCTION public.guard_notification_update() SECURITY INVOKER;
