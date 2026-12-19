-- Admin category management that actually works, and storefront categories from the database.

-- 1. Who may manage the catalogue. The admin screen opens for platform admins, town
--    admins and operations managers, so the database must accept the same people.
CREATE OR REPLACE FUNCTION public.can_manage_catalog()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_super_admin()
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('SUPER_ADMIN', 'ADMIN'))
    OR EXISTS (SELECT 1 FROM public.town_admins WHERE user_id = auth.uid())
    OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER','INVENTORY_MANAGER','OPERATIONS_MANAGER']);
$$;
GRANT EXECUTE ON FUNCTION public.can_manage_catalog() TO authenticated;

DROP POLICY IF EXISTS "Catalog staff manage categories" ON public.categories;
CREATE POLICY "Catalog staff manage categories" ON public.categories FOR ALL TO authenticated
  USING (public.can_manage_catalog())
  WITH CHECK (public.can_manage_catalog());

DROP POLICY IF EXISTS "Public read categories" ON public.categories;
CREATE POLICY "Public read categories" ON public.categories FOR SELECT
  USING (is_active = true OR public.can_manage_catalog());

-- 2. Words that decide which items belong to a category (listings carry free text).
ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS match_terms TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- 3. The categories the customer app already shows, so admins can edit them.
INSERT INTO public.categories (name, slug, image_url, sort_order, is_active, match_terms) VALUES
  ('Veg & Fruits', 'veg-fruits', '/images/grocery/cat-fruits-veggies.webp', 10, true,
    ARRAY['vegetable','fruit','tomato','onion','banana','palak','potato','brinjal']),
  ('Rice & Dal', 'rice-dal', '/images/grocery/cat-staples.webp', 20, true,
    ARRAY['rice','dal','atta','flour','pulse','toor','urad','moong','chana']),
  ('Oil & Masala', 'oil-masala', '/images/grocery/cooking-oil.webp', 30, true,
    ARRAY['oil','masala','spice','turmeric','chilli','powder','jeera']),
  ('Dairy & Eggs', 'dairy-eggs', '/images/grocery/cat-dairy.webp', 40, true,
    ARRAY['milk','dairy','curd','paneer','egg','butter','ghee']),
  ('Snacks', 'snacks', '/images/grocery/cat-snacks.webp', 50, true,
    ARRAY['snack','chips','biscuit','namkeen','cookie','wafer']),
  ('Drinks', 'drinks', '/images/grocery/pharmacy-ors.webp', 60, true,
    ARRAY['drink','beverage','juice','tea','coffee','water','soda']),
  ('Sweets', 'sweets', '/images/grocery/bakery-snacks.webp', 70, true,
    ARRAY['sweet','chikki','chocolate','candy','halwa','laddu']),
  ('Ice cream', 'ice-cream', '/images/grocery/dairy-paneer.webp', 80, true,
    ARRAY['ice cream','ice-cream','icecream','kulfi'])
ON CONFLICT (slug) DO NOTHING;
