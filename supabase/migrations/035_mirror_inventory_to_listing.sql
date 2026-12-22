-- The stock a customer sees (listings.stock_qty) must always equal what the server can actually sell
-- (inventory.available_qty = on hand minus reserved). Until now the two drifted apart, so an item looked
-- in stock but the order failed with "Insufficient available stock".
-- Fix: mirror available stock into the storefront listing on every inventory change, and backfill now.

CREATE OR REPLACE FUNCTION public.mirror_inventory_to_listing()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_listing UUID;
  v_total INT;
BEGIN
  SELECT p.legacy_listing_id INTO v_listing
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
   WHERE pv.id = NEW.variant_id;
  IF v_listing IS NULL THEN RETURN NEW; END IF;
  SELECT COALESCE(SUM(i.available_qty), 0) INTO v_total FROM public.inventory i WHERE i.variant_id = NEW.variant_id;
  UPDATE public.listings SET stock_qty = GREATEST(v_total, 0), updated_at = now()
   WHERE id = v_listing AND stock_qty IS DISTINCT FROM GREATEST(v_total, 0);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mirror_inventory_to_listing ON public.inventory;
CREATE TRIGGER trg_mirror_inventory_to_listing
AFTER INSERT OR UPDATE ON public.inventory
FOR EACH ROW EXECUTE FUNCTION public.mirror_inventory_to_listing();

-- One-time backfill for products that already have inventory.
UPDATE public.listings l
   SET stock_qty = s.total, updated_at = now()
  FROM (
    SELECT p.legacy_listing_id AS listing_id, GREATEST(SUM(i.available_qty), 0)::int AS total
      FROM public.inventory i
      JOIN public.product_variants pv ON pv.id = i.variant_id
      JOIN public.products p ON p.id = pv.product_id
     WHERE p.legacy_listing_id IS NOT NULL
     GROUP BY p.legacy_listing_id
  ) s
 WHERE l.id = s.listing_id AND l.stock_qty IS DISTINCT FROM s.total;
