-- Puts the right bundled photo on each category, and clears photos that did not match.
-- A category with no photo shows an illustration on Home and its first letter in the side list.
-- Admin can still upload a photo for any category later (Admin -> Categories).

UPDATE public.categories SET image_url = '/images/grocery/cat-fruits-veggies.webp' WHERE slug = 'veg-fruits';
UPDATE public.categories SET image_url = '/images/grocery/cat-staples.webp'        WHERE slug = 'rice-dal';
UPDATE public.categories SET image_url = '/images/grocery/spices-masala.webp'      WHERE slug = 'oil-masala';
UPDATE public.categories SET image_url = '/images/grocery/cat-dairy.webp'          WHERE slug = 'dairy-eggs';
UPDATE public.categories SET image_url = '/images/grocery/cat-snacks.webp'         WHERE slug = 'snacks';
UPDATE public.categories SET image_url = '/images/grocery/promo-bakery.webp'       WHERE slug = 'bakery-bread';

-- No matching photo is bundled for these yet.
UPDATE public.categories SET image_url = NULL
 WHERE slug IN ('drinks', 'sweets', 'ice-cream', 'dry-fruits', 'personal-care', 'home-care', 'baby-care');
