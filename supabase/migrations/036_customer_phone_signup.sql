-- Customers can create an account with a phone number + password (no SMS provider needed).
-- The login email behind the scenes is <10 digits>@staff.manaoori.app, never shown or mailed.
-- Only ever creates a plain BUYER account. A number that already has an account is refused.

CREATE OR REPLACE FUNCTION public.signup_phone_customer(p_phone TEXT, p_name TEXT, p_password TEXT)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions AS $$
BEGIN
  RETURN public.create_phone_user(p_phone, p_name, p_password);
END;
$$;
REVOKE ALL ON FUNCTION public.signup_phone_customer(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.signup_phone_customer(TEXT, TEXT, TEXT) TO anon, authenticated;
