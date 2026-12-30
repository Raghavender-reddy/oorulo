-- Internal helpers used only by admin_create_* functions (SECURITY DEFINER callers keep working).
-- Migration 055 re-granted them to authenticated by mistake: any signed-in user could create phone accounts
-- or turn any user into a rider.
REVOKE EXECUTE ON FUNCTION public.create_phone_user(text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.make_rider(uuid,text,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_phone_user(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.make_rider(uuid,text,text,uuid) TO service_role;
