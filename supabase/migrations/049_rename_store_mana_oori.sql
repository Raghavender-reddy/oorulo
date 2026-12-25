-- Customers and riders saw the store called "OoruLo Makthal". The app is Mana Oori.
UPDATE public.shops SET name = regexp_replace(name, '^OoruLo', 'Mana Oori', 'i') WHERE name ~* '^OoruLo';
UPDATE public.warehouses SET name = regexp_replace(name, '^OoruLo', 'Mana Oori', 'i') WHERE name ~* '^OoruLo';
