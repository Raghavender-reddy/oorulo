-- ============================================================================
-- 006_product_images_and_town_catalog.sql
-- 1. Attach crisp curated /images/grocery/*.webp thumbnails to all existing
--    shops & listings.
-- 2. Enrich Anand, Dharwad, and Makthal with balanced grocery, vegetable,
--    fruit, dairy, bakery, oil, and pulses items so every town matches the
--    grocery storefront showcase out of the box.
-- ============================================================================

UPDATE public.towns
SET enabled_categories = ARRAY[
  'Groceries',
  'Vegetables',
  'Fruits',
  'Dairy & Bakery',
  'Pharmacy',
  'Home Services',
  'Repairs'
]
WHERE slug IN ('makthal', 'dharwad', 'anand');

-- Populate cover images on existing shops
UPDATE public.shops SET cover_image_url = '/images/grocery/rice-sona.webp' WHERE id = 'c1000000-0000-4000-8000-000000000011';
UPDATE public.shops SET cover_image_url = '/images/grocery/pharmacy-ors.webp' WHERE id = 'c1000000-0000-4000-8000-000000000012';
UPDATE public.shops SET cover_image_url = '/images/grocery/home-electrician.webp' WHERE id = 'c1000000-0000-4000-8000-000000000013';
UPDATE public.shops SET cover_image_url = '/images/grocery/promo-veg-basket.webp' WHERE id = 'c1000000-0000-4000-8000-000000000001';
UPDATE public.shops SET cover_image_url = '/images/grocery/dairy-paneer.webp' WHERE id = 'c1000000-0000-4000-8000-000000000004';

-- Populate product/service images on existing listings
UPDATE public.listings SET image_url = '/images/grocery/rice-sona.webp' WHERE id IN ('d1000000-0000-4000-8000-000000000101', 'd1000000-0000-4000-8000-000000000001');
UPDATE public.listings SET image_url = '/images/grocery/cooking-oil.webp' WHERE id = 'd1000000-0000-4000-8000-000000000102';
UPDATE public.listings SET image_url = '/images/grocery/pulses-dal.webp' WHERE id = 'd1000000-0000-4000-8000-000000000103';
UPDATE public.listings SET image_url = '/images/grocery/pharmacy-thermometer.webp' WHERE id = 'd1000000-0000-4000-8000-000000000104';
UPDATE public.listings SET image_url = '/images/grocery/pharmacy-ors.webp' WHERE id = 'd1000000-0000-4000-8000-000000000105';
UPDATE public.listings SET image_url = '/images/grocery/home-electrician.webp' WHERE id = 'd1000000-0000-4000-8000-000000000106';
UPDATE public.listings SET image_url = '/images/grocery/home-ac.webp' WHERE id = 'd1000000-0000-4000-8000-000000000107';
UPDATE public.listings SET image_url = '/images/grocery/dairy-paneer.webp' WHERE id = 'd1000000-0000-4000-8000-000000000010';

-- Additional local stores for Anand & Dharwad
INSERT INTO public.shops (
  id,
  owner_id,
  town_id,
  name,
  slug,
  shop_kind,
  category,
  description,
  phone_whatsapp,
  upi_id,
  address_line,
  landmark,
  location,
  delivery_radius_meters,
  min_order_paise,
  delivery_fee_paise,
  cover_image_url,
  is_open,
  is_verified,
  is_featured,
  featured_until
)
VALUES
  (
    'c1000000-0000-4000-8000-000000000005',
    'b1000000-0000-4000-8000-000000000003',
    'a1000000-0000-4000-8000-000000000002',
    'Patel Fresh Kirana & Sabzi Mart',
    'patel-fresh-mart-anand',
    'RETAIL',
    'Vegetables',
    'Farm-fresh vegetables, red apples, bananas, cooking oils, and everyday pulses delivered in Anand.',
    '919825033303',
    'patelmart@okicici',
    'Vallabh Vidyanagar Road, Anand',
    'Near Sardar Statue',
    ST_SetSRID(ST_MakePoint(72.9305, 22.5655), 4326)::geography,
    10000,
    9900,
    1500,
    '/images/grocery/promo-veg-basket.webp',
    true,
    true,
    true,
    now() + interval '30 days'
  ),
  (
    'c1000000-0000-4000-8000-000000000006',
    'b1000000-0000-4000-8000-000000000003',
    'a1000000-0000-4000-8000-000000000002',
    'Charotar Care Pharmacy & Home Needs',
    'charotar-care-pharmacy',
    'RETAIL',
    'Pharmacy',
    'Trusted medicines, ORS packs, digital thermometers, and family wellness essentials in Anand.',
    '919825033303',
    'charotarcare@ybl',
    'Amul Dairy Road, Anand',
    'Opposite City Civic Center',
    ST_SetSRID(ST_MakePoint(72.9272, 22.5632), 4326)::geography,
    10000,
    0,
    NULL,
    '/images/grocery/pharmacy-ors.webp',
    true,
    true,
    false,
    NULL
  ),
  (
    'c1000000-0000-4000-8000-000000000002',
    'b1000000-0000-4000-8000-000000000001',
    'a1000000-0000-4000-8000-000000000001',
    'Kaveri Fruits & Daily Vegetables',
    'kaveri-fruits-vegetables',
    'RETAIL',
    'Vegetables',
    'Morning-harvest vegetables, apples, bananas, spices, and organic dals in Dharwad.',
    '919848011101',
    'kaverifresh@okicici',
    'Saptapur Main Road, Dharwad',
    'Near Market Circle',
    ST_SetSRID(ST_MakePoint(75.0091, 15.4602), 4326)::geography,
    10000,
    7900,
    1500,
    '/images/grocery/fresh-vegetables.webp',
    true,
    true,
    true,
    now() + interval '30 days'
  )
ON CONFLICT (town_id, slug) DO NOTHING;

-- Rich Illustrated Catalog across Anand, Dharwad, and Makthal
INSERT INTO public.listings (
  id,
  shop_id,
  town_id,
  listing_type,
  title,
  description,
  category,
  price_paise,
  mrp_paise,
  unit_label,
  stock_qty,
  service_duration_mins,
  image_url,
  is_available,
  is_featured,
  featured_until
)
VALUES
  -- Extra items in Makthal
  (
    'd1000000-0000-4000-8000-000000000108',
    'c1000000-0000-4000-8000-000000000011',
    'a1000000-0000-4000-8000-000000000004',
    'PRODUCT',
    'Fresh Farm Vegetables Basket',
    'Hand-picked tomatoes, bell peppers, coriander, and seasonal greens sorted fresh daily.',
    'Vegetables',
    14000,
    16000,
    '2 kg combo',
    22,
    NULL,
    '/images/grocery/fresh-vegetables.webp',
    true,
    true,
    now() + interval '20 days'
  ),
  (
    'd1000000-0000-4000-8000-000000000109',
    'c1000000-0000-4000-8000-000000000011',
    'a1000000-0000-4000-8000-000000000004',
    'PRODUCT',
    'Crisp Red Apples & Bananas',
    'Sweet Himachal apples paired with naturally ripened Yelakki bananas.',
    'Fruits',
    18500,
    21000,
    '1.5 kg pack',
    16,
    NULL,
    '/images/grocery/fresh-fruits.webp',
    true,
    false,
    NULL
  ),
  (
    'd1000000-0000-4000-8000-000000000110',
    'c1000000-0000-4000-8000-000000000011',
    'a1000000-0000-4000-8000-000000000004',
    'PRODUCT',
    'Whole Spices & Turmeric Box',
    'Aromatic ginger, red chilli, turmeric root, and whole garam masala spices.',
    'Groceries',
    11500,
    13000,
    '500 g pack',
    28,
    NULL,
    '/images/grocery/spices-masala.webp',
    true,
    false,
    NULL
  ),
  -- Rich Anand Catalog
  (
    'd1000000-0000-4000-8000-000000000011',
    'c1000000-0000-4000-8000-000000000004',
    'a1000000-0000-4000-8000-000000000002',
    'PRODUCT',
    'Farm Fresh A2 Milk Bottle',
    'Chilled pasteurized A2 cow & buffalo milk in hygienic glass bottle.',
    'Dairy & Bakery',
    7200,
    8000,
    '1 L bottle',
    35,
    NULL,
    '/images/grocery/milk-fresh.webp',
    true,
    true,
    now() + interval '20 days'
  ),
  (
    'd1000000-0000-4000-8000-000000000012',
    'c1000000-0000-4000-8000-000000000004',
    'a1000000-0000-4000-8000-000000000002',
    'PRODUCT',
    'Golden Butter Croissants & Loaves',
    'Oven-fresh morning croissants and multigrain bakery loaves.',
    'Dairy & Bakery',
    9500,
    11000,
    '4 pcs pack',
    18,
    NULL,
    '/images/grocery/bakery-snacks.webp',
    true,
    false,
    NULL
  ),
  (
    'd1000000-0000-4000-8000-000000000013',
    'c1000000-0000-4000-8000-000000000005',
    'a1000000-0000-4000-8000-000000000002',
    'PRODUCT',
    'Fresh Bell Peppers & Veg Basket',
    'Crisp red, yellow & green capsicum with organic kitchen vegetables.',
    'Vegetables',
    12900,
    15000,
    '1.5 kg basket',
    24,
    NULL,
    '/images/grocery/fresh-vegetables.webp',
    true,
    true,
    now() + interval '20 days'
  ),
  (
    'd1000000-0000-4000-8000-000000000014',
    'c1000000-0000-4000-8000-000000000005',
    'a1000000-0000-4000-8000-000000000002',
    'PRODUCT',
    'Red Apples & Fresh Bananas',
    'Daily morning orchard fruit pack delivered straight from Anand mandi.',
    'Fruits',
    16500,
    19000,
    '1.5 kg',
    20,
    NULL,
    '/images/grocery/fresh-fruits.webp',
    true,
    false,
    NULL
  ),
  (
    'd1000000-0000-4000-8000-000000000015',
    'c1000000-0000-4000-8000-000000000005',
    'a1000000-0000-4000-8000-000000000002',
    'PRODUCT',
    'Cold-Pressed Cooking Oil (1 L)',
    'Pure unrefined groundnut cooking oil ideal for traditional Gujarati meals.',
    'Groceries',
    24000,
    27000,
    '1 L bottle',
    15,
    NULL,
    '/images/grocery/cooking-oil.webp',
    true,
    false,
    NULL
  ),
  (
    'd1000000-0000-4000-8000-000000000016',
    'c1000000-0000-4000-8000-000000000005',
    'a1000000-0000-4000-8000-000000000002',
    'PRODUCT',
    'Gujarat Aged Kolam Rice (5 kg)',
    'Aromatic everyday white rice cleaned and sorted.',
    'Groceries',
    36500,
    40000,
    '5 kg bag',
    26,
    NULL,
    '/images/grocery/rice-sona.webp',
    true,
    false,
    NULL
  ),
  (
    'd1000000-0000-4000-8000-000000000017',
    'c1000000-0000-4000-8000-000000000006',
    'a1000000-0000-4000-8000-000000000002',
    'PRODUCT',
    'ORS Hydration Family Pack',
    'WHO-recommended electrolyte sachets for instant hydration.',
    'Pharmacy',
    11500,
    13000,
    '6 sachets',
    30,
    NULL,
    '/images/grocery/pharmacy-ors.webp',
    true,
    false,
    NULL
  ),
  -- Rich Dharwad Catalog
  (
    'd1000000-0000-4000-8000-000000000002',
    'c1000000-0000-4000-8000-000000000001',
    'a1000000-0000-4000-8000-000000000001',
    'PRODUCT',
    'Unpolished Toor Dal & Pulses',
    'Clean protein-rich North Karnataka dal pack.',
    'Groceries',
    15200,
    17000,
    '1 kg pack',
    25,
    NULL,
    '/images/grocery/pulses-dal.webp',
    true,
    false,
    NULL
  ),
  (
    'd1000000-0000-4000-8000-000000000003',
    'c1000000-0000-4000-8000-000000000002',
    'a1000000-0000-4000-8000-000000000001',
    'PRODUCT',
    'Fresh Kitchen Vegetables Pack',
    'Handpicked bell peppers, tomatoes, and seasonal farm veggies.',
    'Vegetables',
    13500,
    15500,
    '2 kg combo',
    18,
    NULL,
    '/images/grocery/fresh-vegetables.webp',
    true,
    true,
    now() + interval '20 days'
  ),
  (
    'd1000000-0000-4000-8000-000000000004',
    'c1000000-0000-4000-8000-000000000002',
    'a1000000-0000-4000-8000-000000000001',
    'PRODUCT',
    'Fresh Apples & Yelakki Bananas',
    'Crisp red apples paired with local Karnataka bananas.',
    'Fruits',
    17500,
    20000,
    '1.5 kg pack',
    19,
    NULL,
    '/images/grocery/fresh-fruits.webp',
    true,
    false,
    NULL
  )
ON CONFLICT (id) DO NOTHING;
