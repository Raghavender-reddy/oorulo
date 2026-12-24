-- Grocery categories for Mana Oori. Safe to run again.
-- New categories are added. Existing ones keep the photo and visibility the admin set,
-- and only get their name, order and match words refreshed.

INSERT INTO public.categories (name, slug, image_url, sort_order, is_active, match_terms) VALUES
  ('Veg & Fruits', 'veg-fruits', '/images/grocery/cat-fruits-veggies.webp', 10, true,
    ARRAY['vegetable','fruit','tomato','onion','banana','palak','potato','brinjal','apple','coriander','ginger','chilli','lemon']),
  ('Rice & Dal', 'rice-dal', '/images/grocery/cat-staples.webp', 20, true,
    ARRAY['rice','dal','atta','flour','pulse','toor','urad','moong','chana','poha','rava','sooji','maida','besan']),
  ('Oil & Masala', 'oil-masala', '/images/grocery/cooking-oil.webp', 30, true,
    ARRAY['oil','masala','spice','turmeric','chilli','powder','jeera','salt','sugar','jaggery','mustard','ghee']),
  ('Dairy & Eggs', 'dairy-eggs', '/images/grocery/cat-dairy.webp', 40, true,
    ARRAY['milk','dairy','curd','paneer','egg','butter','cheese','buttermilk','lassi']),
  ('Snacks', 'snacks', '/images/grocery/cat-snacks.webp', 50, true,
    ARRAY['snack','chips','biscuit','namkeen','cookie','wafer','parle','noodles','maggi','mixture']),
  ('Drinks', 'drinks', '/images/grocery/pharmacy-ors.webp', 60, true,
    ARRAY['drink','beverage','juice','tea','coffee','water','soda','cola','energy','squash']),
  ('Sweets', 'sweets', '/images/grocery/bakery-snacks.webp', 70, true,
    ARRAY['sweet','chikki','chocolate','candy','halwa','laddu','toffee','jam']),
  ('Ice cream', 'ice-cream', '/images/grocery/dairy-paneer.webp', 80, true,
    ARRAY['ice cream','ice-cream','icecream','kulfi','cone']),
  ('Bakery & Bread', 'bakery-bread', '/images/grocery/promo-bakery.webp', 90, true,
    ARRAY['bread','bun','cake','rusk','pav','toast','bakery']),
  ('Dry Fruits', 'dry-fruits', '/images/grocery/pulses-dal.webp', 100, true,
    ARRAY['almond','cashew','raisin','dates','pista','walnut','dry fruit','badam']),
  ('Personal Care', 'personal-care', '/images/grocery/pharmacy-thermometer.webp', 110, true,
    ARRAY['shampoo','soap','toothpaste','toothbrush','cream','lotion','powder','razor','sanitary','deodorant','growme','hair']),
  ('Home Care', 'home-care', '/images/grocery/home-ac.webp', 120, true,
    ARRAY['detergent','cleaner','dishwash','floor','phenyl','broom','mop','tissue','garbage','agarbatti','candle']),
  ('Baby Care', 'baby-care', '/images/grocery/milk-fresh.webp', 130, true,
    ARRAY['baby','diaper','cerelac','wipes','infant'])
ON CONFLICT (slug) DO UPDATE
  SET name = EXCLUDED.name,
      sort_order = EXCLUDED.sort_order,
      match_terms = EXCLUDED.match_terms;
