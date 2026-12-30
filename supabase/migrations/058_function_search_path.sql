-- Audit DB advisor: pin search_path on trigger helpers.
ALTER FUNCTION public.set_updated_at() SET search_path = public;
ALTER FUNCTION public.prevent_financial_mutation() SET search_path = public;
