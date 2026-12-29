-- Android app push: each phone registers a Firebase token. The server function sends to these too.
ALTER TABLE public.push_tokens DROP CONSTRAINT IF EXISTS push_tokens_platform_check;
ALTER TABLE public.push_tokens
  ADD CONSTRAINT push_tokens_platform_check
  CHECK (platform IN ('ANDROID_PWA', 'IOS_PWA', 'DESKTOP_WEB', 'ANDROID_APP'));

CREATE OR REPLACE FUNCTION public.save_native_push_token(p_token TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  IF p_token IS NULL OR length(p_token) < 20 THEN
    RETURN false;
  END IF;
  INSERT INTO public.push_tokens (user_id, token, platform)
  VALUES (auth.uid(), p_token, 'ANDROID_APP')
  ON CONFLICT (token) DO UPDATE SET user_id = auth.uid(), platform = 'ANDROID_APP', updated_at = now();
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.save_native_push_token(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_native_push_token(TEXT) TO authenticated;

GRANT SELECT, DELETE ON public.push_tokens TO service_role;
NOTIFY pgrst, 'reload schema';
