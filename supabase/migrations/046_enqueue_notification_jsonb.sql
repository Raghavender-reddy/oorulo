-- Assigning a rider failed: "function enqueue_notification(uuid, unknown, text, unknown, jsonb) does not exist".
-- Some functions pass a JSON payload as the last argument. Accept it and store the id we can link to.
CREATE OR REPLACE FUNCTION public.enqueue_notification(
  p_user_id UUID,
  p_title TEXT,
  p_body TEXT,
  p_notification_type TEXT,
  p_data JSONB
)
RETURNS UUID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.enqueue_notification(
    p_user_id, p_title, p_body, p_notification_type,
    COALESCE(p_data ->> 'run_id', p_data ->> 'order_id')
  );
$$;
GRANT EXECUTE ON FUNCTION public.enqueue_notification(UUID, TEXT, TEXT, TEXT, JSONB) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
