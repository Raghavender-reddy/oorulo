-- Admin broadcast alerts (greetings, prize drops, offers) sent to phones as push notifications.
CREATE TABLE IF NOT EXISTS public.push_broadcasts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  audience TEXT NOT NULL,
  recipients INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.push_broadcasts ENABLE ROW LEVEL SECURITY;
-- No direct access: only the function below reads and writes this table.

CREATE OR REPLACE FUNCTION public.can_send_broadcast()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role::text IN ('SUPER_ADMIN', 'ADMIN')
  ) OR EXISTS (
    SELECT 1 FROM public.user_roles ur JOIN public.roles ro ON ro.id = ur.role_id
    WHERE ur.user_id = auth.uid() AND ur.is_active = true AND ro.code IN ('SUPER_ADMIN', 'ADMIN')
  );
$$;
GRANT EXECUTE ON FUNCTION public.can_send_broadcast() TO authenticated;

-- audience: ME (a test to yourself), PAST_BUYERS (people who have ordered), EVERYONE (every phone that has alerts on)
CREATE OR REPLACE FUNCTION public.send_broadcast_push(p_title TEXT, p_body TEXT, p_audience TEXT DEFAULT 'ME')
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_title TEXT := btrim(COALESCE(p_title, ''));
  v_body TEXT := btrim(COALESCE(p_body, ''));
  v_id UUID := gen_random_uuid();
  v_count INT := 0;
  r RECORD;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_send_broadcast() THEN
    RAISE EXCEPTION 'Only an admin can send alerts' USING ERRCODE = '42501';
  END IF;
  IF length(v_title) = 0 OR length(v_title) > 60 THEN
    RAISE EXCEPTION 'Title must be 1 to 60 characters';
  END IF;
  IF length(v_body) = 0 OR length(v_body) > 160 THEN
    RAISE EXCEPTION 'Message must be 1 to 160 characters';
  END IF;
  IF p_audience NOT IN ('ME', 'PAST_BUYERS', 'EVERYONE') THEN
    RAISE EXCEPTION 'Unknown audience';
  END IF;
  IF p_audience <> 'ME' AND EXISTS (
    SELECT 1 FROM public.push_broadcasts WHERE audience <> 'ME' AND created_at > now() - interval '60 seconds'
  ) THEN
    RAISE EXCEPTION 'An alert was just sent. Wait a minute before sending another.';
  END IF;

  FOR r IN
    SELECT DISTINCT d.user_id
    FROM (
      SELECT user_id FROM public.push_subscriptions
      UNION
      SELECT user_id FROM public.push_tokens
    ) d
    WHERE (p_audience = 'EVERYONE')
       OR (p_audience = 'ME' AND d.user_id = auth.uid())
       OR (p_audience = 'PAST_BUYERS' AND EXISTS (SELECT 1 FROM public.orders o WHERE o.buyer_id = d.user_id))
    LIMIT 2000
  LOOP
    PERFORM public.enqueue_notification(r.user_id, v_title, v_body, 'PROMO', v_id::text);
    v_count := v_count + 1;
  END LOOP;

  INSERT INTO public.push_broadcasts (id, sender_id, title, body, audience, recipients)
  VALUES (v_id, auth.uid(), v_title, v_body, p_audience, v_count);
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.send_broadcast_push(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_broadcast_push(TEXT, TEXT, TEXT) TO authenticated;
NOTIFY pgrst, 'reload schema';
