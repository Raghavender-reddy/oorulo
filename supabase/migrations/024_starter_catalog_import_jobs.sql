-- REQ-14: starter catalogue, import jobs, import limits.

CREATE TABLE IF NOT EXISTS public.starter_catalog (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  package_size TEXT NOT NULL,
  category_slug TEXT,
  barcode TEXT,
  suggested_mrp_paise BIGINT NOT NULL DEFAULT 0 CHECK (suggested_mrp_paise >= 0),
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (name, package_size)
);
ALTER TABLE public.starter_catalog ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Catalog staff read starter" ON public.starter_catalog;
CREATE POLICY "Catalog staff read starter" ON public.starter_catalog
  FOR SELECT USING (public.can_manage_catalog());
DROP POLICY IF EXISTS "Catalog staff manage starter" ON public.starter_catalog;
CREATE POLICY "Catalog staff manage starter" ON public.starter_catalog
  FOR ALL USING (public.can_manage_catalog()) WITH CHECK (public.can_manage_catalog());

INSERT INTO public.starter_catalog (name, package_size, category_slug, suggested_mrp_paise, sort_order) VALUES
  ('Sona Masoori Rice', '5 kg', 'rice-dal', 32000, 10),
  ('Sona Masoori Rice', '25 kg', 'rice-dal', 150000, 11),
  ('Toor Dal', '1 kg', 'rice-dal', 16000, 12),
  ('Moong Dal', '1 kg', 'rice-dal', 14500, 13),
  ('Chana Dal', '1 kg', 'rice-dal', 11000, 14),
  ('Wheat Atta', '5 kg', 'rice-dal', 26000, 15),
  ('Sunflower Oil', '1 L', 'oil-masala', 14000, 20),
  ('Groundnut Oil', '1 L', 'oil-masala', 19000, 21),
  ('Turmeric Powder', '100 g', 'oil-masala', 3500, 22),
  ('Red Chilli Powder', '100 g', 'oil-masala', 4500, 23),
  ('Coriander Powder', '100 g', 'oil-masala', 3000, 24),
  ('Salt', '1 kg', 'oil-masala', 2800, 25),
  ('Sugar', '1 kg', 'oil-masala', 4800, 26),
  ('Tea Powder', '250 g', 'drinks', 12000, 30),
  ('Coffee Powder', '200 g', 'drinks', 18000, 31),
  ('Milk', '500 ml', 'dairy-eggs', 3000, 40),
  ('Curd', '500 g', 'dairy-eggs', 3500, 41),
  ('Eggs', '6 pcs', 'dairy-eggs', 4800, 42),
  ('Butter', '100 g', 'dairy-eggs', 6000, 43),
  ('Potato', '1 kg', 'veg-fruits', 4000, 50),
  ('Onion', '1 kg', 'veg-fruits', 4500, 51),
  ('Tomato', '1 kg', 'veg-fruits', 3500, 52),
  ('Banana', '1 dozen', 'veg-fruits', 6000, 53),
  ('Biscuits', '1 pack', 'snacks', 1000, 60),
  ('Potato Chips', '1 pack', 'snacks', 2000, 61),
  ('Soft Drink', '750 ml', 'drinks', 4000, 62),
  ('Bath Soap', '1 pc', NULL, 4000, 70),
  ('Detergent Powder', '1 kg', NULL, 12000, 71)
ON CONFLICT (name, package_size) DO NOTHING;

-- Each import is one job with a result per row.
CREATE TABLE IF NOT EXISTS public.import_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  source TEXT NOT NULL CHECK (source IN ('FILE', 'STARTER', 'SCAN')),
  file_name TEXT,
  status TEXT NOT NULL DEFAULT 'DONE' CHECK (status IN ('RUNNING', 'DONE', 'FAILED')),
  total_rows INT NOT NULL DEFAULT 0,
  created_count INT NOT NULL DEFAULT 0,
  updated_count INT NOT NULL DEFAULT 0,
  failed_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.import_rows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES public.import_jobs(id) ON DELETE CASCADE,
  row_number INT NOT NULL,
  name TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('CREATED', 'UPDATED', 'FAILED', 'SKIPPED')),
  error_text TEXT
);
CREATE INDEX IF NOT EXISTS idx_import_rows_job ON public.import_rows (job_id, row_number);

ALTER TABLE public.import_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_rows ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Catalog staff manage import jobs" ON public.import_jobs;
CREATE POLICY "Catalog staff manage import jobs" ON public.import_jobs
  FOR ALL USING (public.can_manage_catalog()) WITH CHECK (public.can_manage_catalog());
DROP POLICY IF EXISTS "Catalog staff manage import rows" ON public.import_rows;
CREATE POLICY "Catalog staff manage import rows" ON public.import_rows
  FOR ALL USING (public.can_manage_catalog()) WITH CHECK (public.can_manage_catalog());

-- Limits live in platform_settings.
INSERT INTO public.platform_settings (key, value, description) VALUES
  ('import_max_file_kb', '2048'::jsonb, 'Biggest product file an admin can upload, in KB'),
  ('import_max_rows', '1000'::jsonb, 'Most rows allowed in one product import')
ON CONFLICT (key) DO NOTHING;

NOTIFY pgrst, 'reload schema';
