-- REQ-16 follow-ups: rider invites before first sign-in, release of a blocked rider's unstarted runs,
-- and day-by-day totals for reports.

-- ---------------------------------------------------------------------------
-- Rider invites
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rider_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT,
  phone10 TEXT,
  vehicle_type TEXT NOT NULL DEFAULT 'BIKE' CHECK (vehicle_type IN ('BIKE', 'SCOOTER', 'EV_VAN', 'CYCLE')),
  vehicle_number TEXT,
  town_id UUID REFERENCES public.towns(id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_at TIMESTAMPTZ,
  CHECK (email IS NOT NULL OR phone10 IS NOT NULL)
);
ALTER TABLE public.rider_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rider_invites FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.make_rider(p_user UUID, p_vehicle TEXT, p_number TEXT, p_town UUID)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_partner UUID;
  v_role UUID;
BEGIN
  SELECT id INTO v_partner FROM public.delivery_partners WHERE user_id = p_user;
  IF v_partner IS NULL THEN
    INSERT INTO public.delivery_partners (user_id, town_id, vehicle_type, vehicle_number)
    VALUES (p_user, p_town, p_vehicle, NULLIF(trim(COALESCE(p_number, '')), ''))
    RETURNING id INTO v_partner;
  END IF;
  SELECT id INTO v_role FROM public.roles WHERE code = 'DELIVERY_PARTNER';
  IF v_role IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_user AND role_id = v_role AND town_id IS NULL) THEN
      UPDATE public.user_roles SET is_active = true WHERE user_id = p_user AND role_id = v_role AND town_id IS NULL;
    ELSE
      INSERT INTO public.user_roles (user_id, role_id, town_id, assigned_by, is_active)
      VALUES (p_user, v_role, NULL, auth.uid(), true);
    END IF;
  END IF;
  RETURN v_partner;
END;
$$;
REVOKE ALL ON FUNCTION public.make_rider(UUID, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.admin_add_rider(TEXT, TEXT, TEXT, UUID);
-- Returns the rider id, or NULL when the person has not signed in yet and an invite was saved instead.
CREATE OR REPLACE FUNCTION public.admin_add_rider(
  p_contact TEXT, p_vehicle_type TEXT DEFAULT 'BIKE', p_vehicle_number TEXT DEFAULT NULL, p_town_id UUID DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user UUID;
  v_is_email BOOLEAN := position('@' IN COALESCE(p_contact, '')) > 0;
  v_digits TEXT := right(regexp_replace(COALESCE(p_contact, ''), '\D', '', 'g'), 10);
  v_partner UUID;
BEGIN
  IF NOT public.can_manage_rules() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_contact IS NULL OR trim(p_contact) = '' OR (NOT v_is_email AND length(v_digits) < 10) THEN
    RAISE EXCEPTION 'Enter a valid email or a 10 digit phone number' USING ERRCODE = 'P0050';
  END IF;
  IF p_vehicle_type NOT IN ('BIKE', 'SCOOTER', 'EV_VAN', 'CYCLE') THEN
    RAISE EXCEPTION 'Pick a vehicle type' USING ERRCODE = 'P0051';
  END IF;

  IF v_is_email THEN
    SELECT u.id INTO v_user FROM auth.users u WHERE lower(u.email) = lower(trim(p_contact)) LIMIT 1;
  ELSE
    SELECT p.id INTO v_user FROM public.profiles p
     WHERE right(regexp_replace(COALESCE(p.phone, ''), '\D', '', 'g'), 10) = v_digits LIMIT 1;
  END IF;

  IF v_user IS NOT NULL AND EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user) THEN
    IF EXISTS (SELECT 1 FROM public.delivery_partners WHERE user_id = v_user) THEN
      RAISE EXCEPTION 'RIDER_EXISTS: this person is already a rider' USING ERRCODE = 'P0053';
    END IF;
    v_partner := public.make_rider(v_user, p_vehicle_type, p_vehicle_number, p_town_id);
    PERFORM public.log_audit_event('ADD_RIDER', 'delivery_partner', v_partner::text, p_town_id, '{}'::jsonb);
    RETURN v_partner;
  END IF;

  -- Not signed in yet: keep an invite. They become a rider the moment they sign in.
  IF NOT EXISTS (
    SELECT 1 FROM public.rider_invites
     WHERE claimed_at IS NULL
       AND ((v_is_email AND lower(email) = lower(trim(p_contact))) OR (NOT v_is_email AND phone10 = v_digits))
  ) THEN
    INSERT INTO public.rider_invites (email, phone10, vehicle_type, vehicle_number, town_id, created_by)
    VALUES (CASE WHEN v_is_email THEN lower(trim(p_contact)) END,
            CASE WHEN NOT v_is_email THEN v_digits END,
            p_vehicle_type, NULLIF(trim(COALESCE(p_vehicle_number, '')), ''), p_town_id, auth.uid());
  END IF;
  PERFORM public.log_audit_event('INVITE_RIDER', 'rider_invite', NULL, p_town_id, '{}'::jsonb);
  RETURN NULL;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_add_rider(TEXT, TEXT, TEXT, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.trg_claim_rider_invite()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email TEXT;
  v_digits TEXT := right(regexp_replace(COALESCE(NEW.phone, ''), '\D', '', 'g'), 10);
  inv RECORD;
BEGIN
  SELECT lower(email) INTO v_email FROM auth.users WHERE id = NEW.id;
  SELECT * INTO inv FROM public.rider_invites
   WHERE claimed_at IS NULL
     AND ((v_email IS NOT NULL AND email = v_email) OR (length(v_digits) = 10 AND phone10 = v_digits))
   ORDER BY created_at LIMIT 1;
  IF FOUND THEN
    PERFORM public.make_rider(NEW.id, inv.vehicle_type, inv.vehicle_number, inv.town_id);
    UPDATE public.rider_invites SET claimed_at = now() WHERE id = inv.id;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;  -- never block a sign-in because of an invite
END;
$$;
DROP TRIGGER IF EXISTS claim_rider_invite ON public.profiles;
CREATE TRIGGER claim_rider_invite
  AFTER INSERT OR UPDATE OF phone ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.trg_claim_rider_invite();

CREATE OR REPLACE FUNCTION public.admin_rider_invites()
RETURNS TABLE (id UUID, contact TEXT, vehicle_type TEXT, created_at TIMESTAMPTZ)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_manage_orders() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT i.id, COALESCE(i.email, i.phone10), i.vehicle_type, i.created_at
    FROM public.rider_invites i WHERE i.claimed_at IS NULL ORDER BY i.created_at DESC;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_rider_invites() TO authenticated;

-- ---------------------------------------------------------------------------
-- Blocking a rider releases runs that have not started; goods already picked up stay and alert admin.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.admin_set_rider_blocked(UUID, BOOLEAN, TEXT);
CREATE OR REPLACE FUNCTION public.admin_set_rider_blocked(p_partner_id UUID, p_blocked BOOLEAN, p_reason TEXT DEFAULT NULL)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_released INT := 0;
  run RECORD;
  leg RECORD;
BEGIN
  IF NOT public.can_manage_rules() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_blocked AND (p_reason IS NULL OR trim(p_reason) = '') THEN
    RAISE EXCEPTION 'Give a reason for blocking' USING ERRCODE = 'P0054';
  END IF;
  UPDATE public.delivery_partners
     SET is_active = NOT p_blocked,
         is_available = CASE WHEN p_blocked THEN false ELSE is_available END,
         blocked_reason = CASE WHEN p_blocked THEN trim(p_reason) ELSE NULL END,
         blocked_at = CASE WHEN p_blocked THEN now() ELSE NULL END
   WHERE id = p_partner_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rider not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_blocked THEN
    -- Runs the rider has not started: take the orders back so they can be given to someone else.
    FOR run IN
      SELECT id FROM public.delivery_runs
       WHERE delivery_partner_id = p_partner_id AND status IN ('ASSIGNED', 'ACCEPTED')
    LOOP
      FOR leg IN
        SELECT f.id, f.order_id, f.shop_id, f.leg_type, o.town_id
          FROM public.delivery_run_fulfillments drf
          JOIN public.order_fulfillments f ON f.id = drf.fulfillment_id
          JOIN public.orders o ON o.id = f.order_id
         WHERE drf.run_id = run.id AND drf.is_active = true
      LOOP
        UPDATE public.delivery_run_fulfillments SET is_active = false WHERE run_id = run.id AND fulfillment_id = leg.id;
        UPDATE public.order_fulfillments
           SET fulfillment_status = CASE WHEN leg.leg_type = 'GROCERY_WAREHOUSE' THEN 'PACKED' ELSE 'READY_FOR_PICKUP' END,
               updated_at = now()
         WHERE id = leg.id AND fulfillment_status = 'OUT_FOR_DELIVERY';
        PERFORM public.raise_ops_alert('NO_RIDER', 'HIGH', 'A rider was blocked. Give this order to another rider',
          'The blocked rider had not picked this order up yet. Assign a new rider.',
          leg.order_id, leg.id, leg.shop_id, leg.town_id, '{}'::jsonb);
      END LOOP;
      UPDATE public.delivery_runs SET status = 'CANCELLED', updated_at = now() WHERE id = run.id;
      v_released := v_released + 1;
    END LOOP;

    -- Runs already on the road stay with the rider, but admin is told.
    FOR leg IN
      SELECT f.id, f.order_id, f.shop_id, o.town_id
        FROM public.delivery_runs r
        JOIN public.delivery_run_fulfillments drf ON drf.run_id = r.id AND drf.is_active = true
        JOIN public.order_fulfillments f ON f.id = drf.fulfillment_id
        JOIN public.orders o ON o.id = f.order_id
       WHERE r.delivery_partner_id = p_partner_id AND r.status IN ('PICKED_UP', 'IN_TRANSIT')
    LOOP
      PERFORM public.raise_ops_alert('NO_RIDER', 'HIGH', 'A blocked rider still has an order on the road',
        'This order is already with the rider. Call them or send someone to collect it.',
        leg.order_id, leg.id, leg.shop_id, leg.town_id, '{}'::jsonb);
    END LOOP;
  END IF;

  PERFORM public.log_audit_event(CASE WHEN p_blocked THEN 'BLOCK_RIDER' ELSE 'UNBLOCK_RIDER' END,
    'delivery_partner', p_partner_id::text, NULL, jsonb_build_object('reason', p_reason, 'released_runs', v_released));
  RETURN v_released;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_set_rider_blocked(UUID, BOOLEAN, TEXT) TO authenticated;

-- ---------------------------------------------------------------------------
-- Day-by-day totals (IST days), read only.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_daily_totals(p_from DATE, p_to DATE, p_town_id UUID DEFAULT NULL)
RETURNS TABLE (day DATE, orders_count BIGINT, delivered_count BIGINT, cancelled_count BIGINT, sales_paise BIGINT, discount_paise BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_manage_orders() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_to < p_from OR p_to - p_from > 92 THEN
    RAISE EXCEPTION 'Pick at most 92 days' USING ERRCODE = 'P0070';
  END IF;
  RETURN QUERY
  SELECT d::date,
         COUNT(o.id),
         COUNT(o.id) FILTER (WHERE o.status::text = 'DELIVERED'),
         COUNT(o.id) FILTER (WHERE o.status::text = 'CANCELLED'),
         COALESCE(SUM(o.total_paise) FILTER (WHERE o.status::text = 'DELIVERED'), 0)::bigint,
         COALESCE(SUM(o.discount_paise) FILTER (WHERE o.status::text = 'DELIVERED'), 0)::bigint
  FROM generate_series(p_from, p_to, interval '1 day') AS d
  LEFT JOIN public.orders o
    ON (o.created_at AT TIME ZONE 'Asia/Kolkata')::date = d::date
   AND (p_town_id IS NULL OR o.town_id = p_town_id)
  GROUP BY d
  ORDER BY d DESC;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_daily_totals(DATE, DATE, UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
