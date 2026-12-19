-- Tables made in 024 and 025 had no table privileges, so the app got "permission denied" (42501).
-- Row level security still decides which rows a person may see.
GRANT SELECT ON public.offers, public.offer_targets TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.starter_catalog TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.import_jobs, public.import_rows TO authenticated;
NOTIFY pgrst, 'reload schema';
