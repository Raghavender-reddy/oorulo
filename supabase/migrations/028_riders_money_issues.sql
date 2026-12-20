-- REQ-16: riders (list, add, block), rider cash settlement, and handling customer problems.
-- Nothing here changes an existing rider, settlement or ticket row on its own.

ALTER TABLE public.delivery_partners
  ADD COLUMN IF NOT EXISTS blocked_reason TEXT,
  ADD COLUMN IF NOT EXISTS blocked_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.admin_riders()
RETURNS TABLE (
  id UUID, name TEXT, phone TEXT, vehicle_type TEXT, vehicle_number TEXT,
  is_active BOOLEAN, is_available BOOLEAN, blocked_reason TEXT, open_runs BIGINT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_manage_orders() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT dp.id, p.full_name, p.phone, dp.vehicle_type, dp.vehicle_number, dp.is_active, dp.is_available, dp.blocked_reason,
         (SELECT COUNT(*) FROM public.delivery_runs r
           WHERE r.delivery_partner_id = dp.id AND r.status NOT IN ('COMPLETED', 'CANCELLED', 'FAILED'))
  FROM public.delivery_partners dp
  JOIN public.profiles p ON p.id = dp.user_id
  ORDER BY dp.is_active DESC, p.full_name;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_riders() TO authenticated;

-- Add a rider from someone who already signed in once. p_contact is their email or phone number.
CREATE OR REPLACE FUNCTION public.admin_add_rider(
  p_contact TEXT, p_vehicle_type TEXT DEFAULT 'BIKE', p_vehicle_number TEXT DEFAULT NULL, p_town_id UUID DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user UUID;
  v_digits TEXT := right(regexp_replace(COALESCE(p_contact, ''), '\D', '', 'g'), 10);
  v_partner UUID;
  v_role UUID;
BEGIN
  IF NOT public.can_manage_rules() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_contact IS NULL OR trim(p_contact) = '' THEN
    RAISE EXCEPTION 'Enter the email or phone number' USING ERRCODE = 'P0050';
  END IF;
  IF p_vehicle_type NOT IN ('BIKE', 'SCOOTER', 'EV_VAN', 'CYCLE') THEN
    RAISE EXCEPTION 'Pick a vehicle type' USING ERRCODE = 'P0051';
  END IF;

  IF position('@' IN p_contact) > 0 THEN
    SELECT u.id INTO v_user FROM auth.users u WHERE lower(u.email) = lower(trim(p_contact)) LIMIT 1;
  ELSIF length(v_digits) = 10 THEN
    SELECT p.id INTO v_user FROM public.profiles p WHERE right(regexp_replace(COALESCE(p.phone, ''), '\D', '', 'g'), 10) = v_digits LIMIT 1;
  END IF;
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'RIDER_NOT_FOUND: that person has not signed in to the app yet' USING ERRCODE = 'P0052';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user) THEN
    RAISE EXCEPTION 'RIDER_NOT_FOUND: that person has not signed in to the app yet' USING ERRCODE = 'P0052';
  END IF;

  SELECT id INTO v_partner FROM public.delivery_partners WHERE user_id = v_user;
  IF v_partner IS NOT NULL THEN
    RAISE EXCEPTION 'RIDER_EXISTS: this person is already a rider' USING ERRCODE = 'P0053';
  END IF;

  INSERT INTO public.delivery_partners (user_id, town_id, vehicle_type, vehicle_number)
  VALUES (v_user, p_town_id, p_vehicle_type, NULLIF(trim(COALESCE(p_vehicle_number, '')), ''))
  RETURNING id INTO v_partner;

  SELECT id INTO v_role FROM public.roles WHERE code = 'DELIVERY_PARTNER';
  IF v_role IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = v_user AND role_id = v_role AND town_id IS NULL
  ) THEN
    INSERT INTO public.user_roles (user_id, role_id, town_id, assigned_by, is_active)
    VALUES (v_user, v_role, NULL, auth.uid(), true);
  ELSIF v_role IS NOT NULL THEN
    UPDATE public.user_roles SET is_active = true WHERE user_id = v_user AND role_id = v_role AND town_id IS NULL;
  END IF;

  PERFORM public.log_audit_event('ADD_RIDER', 'delivery_partner', v_partner::text, p_town_id, '{}'::jsonb);
  RETURN v_partner;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_add_rider(TEXT, TEXT, TEXT, UUID) TO authenticated;

-- Blocking stops new assignments; the rider's history and open runs stay.
CREATE OR REPLACE FUNCTION public.admin_set_rider_blocked(p_partner_id UUID, p_blocked BOOLEAN, p_reason TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
  PERFORM public.log_audit_event(CASE WHEN p_blocked THEN 'BLOCK_RIDER' ELSE 'UNBLOCK_RIDER' END,
    'delivery_partner', p_partner_id::text, NULL, jsonb_build_object('reason', p_reason));
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_set_rider_blocked(UUID, BOOLEAN, TEXT) TO authenticated;

-- Cash each rider collected on a day, and what they handed over.
CREATE OR REPLACE FUNCTION public.admin_rider_cash(p_date DATE DEFAULT NULL)
RETURNS TABLE (
  partner_id UUID, name TEXT, expected_paise BIGINT, handed_over_paise BIGINT,
  shortfall_paise BIGINT, status TEXT, notes TEXT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_manage_orders() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT s.delivery_partner_id, p.full_name, s.expected_cash_paise, s.handed_over_paise,
         s.shortfall_paise, s.status, s.notes
  FROM public.rider_cash_settlements s
  JOIN public.delivery_partners dp ON dp.id = s.delivery_partner_id
  JOIN public.profiles p ON p.id = dp.user_id
  WHERE s.settlement_date = COALESCE(p_date, (now() AT TIME ZONE 'Asia/Kolkata')::date)
  ORDER BY p.full_name;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_rider_cash(DATE) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_settle_rider_cash(
  p_partner_id UUID, p_date DATE, p_handed_over_paise BIGINT, p_notes TEXT DEFAULT NULL
) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_expected BIGINT;
  v_status TEXT;
BEGIN
  IF NOT public.can_manage_orders() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_handed_over_paise IS NULL OR p_handed_over_paise < 0 THEN
    RAISE EXCEPTION 'Amount cannot be negative' USING ERRCODE = 'P0055';
  END IF;
  SELECT expected_cash_paise INTO v_expected FROM public.rider_cash_settlements
   WHERE delivery_partner_id = p_partner_id AND settlement_date = p_date;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No cash recorded for this rider on that day' USING ERRCODE = 'P0002';
  END IF;
  v_status := CASE WHEN p_handed_over_paise = v_expected THEN 'SETTLED' ELSE 'SHORTFALL_OPEN' END;
  UPDATE public.rider_cash_settlements
     SET handed_over_paise = p_handed_over_paise, status = v_status,
         reconciled_by = auth.uid(), reconciled_at = now(), notes = NULLIF(trim(COALESCE(p_notes, '')), '')
   WHERE delivery_partner_id = p_partner_id AND settlement_date = p_date;
  PERFORM public.log_audit_event('SETTLE_RIDER_CASH', 'rider_cash_settlement', p_partner_id::text, NULL,
    jsonb_build_object('date', p_date, 'expected', v_expected, 'handed_over', p_handed_over_paise));
  RETURN v_status;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_settle_rider_cash(UUID, DATE, BIGINT, TEXT) TO authenticated;

-- Customer problems with the order they are about.
CREATE OR REPLACE FUNCTION public.admin_support_tickets(p_open_only BOOLEAN DEFAULT true)
RETURNS TABLE (
  ticket_id UUID, ticket_number TEXT, order_id UUID, order_number TEXT, order_total_paise BIGINT,
  order_paid BOOLEAN, category TEXT, subject TEXT, status TEXT, priority TEXT,
  created_at TIMESTAMPTZ, customer_name TEXT, first_message TEXT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_manage_orders() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT t.id, t.ticket_number, t.order_id, o.order_number, o.total_paise,
         (o.payment_status::text = 'PAID'), t.category, t.subject, t.status, t.priority, t.created_at, p.full_name,
         (SELECT m.body FROM public.support_messages m WHERE m.ticket_id = t.id ORDER BY m.created_at LIMIT 1)
  FROM public.support_tickets t
  LEFT JOIN public.orders o ON o.id = t.order_id
  LEFT JOIN public.profiles p ON p.id = t.user_id
  WHERE (NOT p_open_only) OR t.status IN ('OPEN', 'IN_PROGRESS')
  ORDER BY CASE t.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END, t.created_at DESC
  LIMIT 100;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_support_tickets(BOOLEAN) TO authenticated;

-- Close a problem. A refund is optional, never more than the order total, and only once.
CREATE OR REPLACE FUNCTION public.admin_resolve_ticket(p_ticket_id UUID, p_note TEXT, p_refund_paise BIGINT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_ticket public.support_tickets%ROWTYPE;
  v_total BIGINT;
  v_refunded BIGINT;
BEGIN
  IF NOT public.can_manage_orders() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_note IS NULL OR trim(p_note) = '' THEN
    RAISE EXCEPTION 'Write a short note for the customer' USING ERRCODE = 'P0060';
  END IF;
  SELECT * INTO v_ticket FROM public.support_tickets WHERE id = p_ticket_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Problem not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_ticket.status IN ('RESOLVED', 'CLOSED') THEN
    RAISE EXCEPTION 'This problem is already closed' USING ERRCODE = 'P0061';
  END IF;

  IF p_refund_paise IS NOT NULL AND p_refund_paise > 0 THEN
    IF v_ticket.order_id IS NULL THEN
      RAISE EXCEPTION 'This problem has no order to refund' USING ERRCODE = 'P0062';
    END IF;
    SELECT total_paise INTO v_total FROM public.orders WHERE id = v_ticket.order_id;
    SELECT COALESCE(SUM(amount_paise), 0) INTO v_refunded FROM public.refunds
     WHERE order_id = v_ticket.order_id AND status IN ('REQUESTED', 'APPROVED', 'PROCESSED');
    IF p_refund_paise + v_refunded > v_total THEN
      RAISE EXCEPTION 'REFUND_TOO_HIGH: refunds cannot be more than the order total' USING ERRCODE = 'P0063';
    END IF;
    INSERT INTO public.refunds (order_id, requested_by, approved_by, amount_paise, reason, status)
    VALUES (v_ticket.order_id, v_ticket.user_id, auth.uid(), p_refund_paise, trim(p_note), 'APPROVED');
  END IF;

  INSERT INTO public.support_messages (ticket_id, sender_id, is_staff, body)
  VALUES (p_ticket_id, auth.uid(), true, trim(p_note));
  UPDATE public.support_tickets SET status = 'RESOLVED', updated_at = now() WHERE id = p_ticket_id;

  BEGIN
    PERFORM public.enqueue_notification(v_ticket.user_id, 'Your problem is sorted',
      trim(p_note), 'SUPPORT', v_ticket.ticket_number);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  PERFORM public.log_audit_event('RESOLVE_TICKET', 'support_ticket', p_ticket_id::text, NULL,
    jsonb_build_object('refund_paise', p_refund_paise));
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_resolve_ticket(UUID, TEXT, BIGINT) TO authenticated;

NOTIFY pgrst, 'reload schema';
