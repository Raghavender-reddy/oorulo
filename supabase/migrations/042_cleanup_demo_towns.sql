-- Keep only Makthal live. Demo towns stay in the database but are unlaunched,
-- and their warehouses (including the old Central warehouse) stop operating.

UPDATE public.towns
   SET is_launched = false
 WHERE slug <> 'makthal';

UPDATE public.towns
   SET is_launched = true
 WHERE slug = 'makthal';

UPDATE public.warehouses w
   SET is_operational = false
 WHERE w.town_id IS DISTINCT FROM (SELECT id FROM public.towns WHERE slug = 'makthal');

UPDATE public.warehouses
   SET is_central = false
 WHERE is_central = true;

NOTIFY pgrst, 'reload schema';
