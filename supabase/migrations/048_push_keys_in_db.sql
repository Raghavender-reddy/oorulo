-- The push keys are now created by the send-push function itself and kept here.
-- Nobody can read this table from the app; only the server function (service role) can.
CREATE TABLE IF NOT EXISTS public.push_keys (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  public_key TEXT NOT NULL,
  private_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.push_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_keys FROM anon, authenticated;

-- Remove the hand-typed key that was not valid.
DELETE FROM public.platform_settings WHERE key = 'web_push_public_key';

CREATE OR REPLACE FUNCTION public.get_push_public_key()
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public_key FROM public.push_keys WHERE id = 1;
$$;
GRANT EXECUTE ON FUNCTION public.get_push_public_key() TO authenticated;
NOTIFY pgrst, 'reload schema';
