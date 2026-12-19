-- 017: keep the house or flat number on its own, next to the combined address line.
-- Additive and nullable; old rows stay valid (the number is simply inside address_line).
ALTER TABLE public.buyer_addresses
  ADD COLUMN IF NOT EXISTS house_no TEXT;

-- Label is already NOT NULL DEFAULT 'Home' (005); make sure no old row is blank.
UPDATE public.buyer_addresses SET label = 'Home' WHERE label IS NULL OR btrim(label) = '';
