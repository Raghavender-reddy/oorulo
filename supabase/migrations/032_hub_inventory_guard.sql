-- Grocery stock belongs to Oorulo: only catalogue/warehouse staff may add listings to the hub (stock updates by orders are untouched).
-- Restaurants stay independent: their owners manage their own menu (their own shop only, RLS already checks that).
CREATE OR REPLACE FUNCTION public.guard_hub_listings()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_hub BOOLEAN;
BEGIN
  SELECT COALESCE(is_hub, false) INTO v_hub FROM public.shops WHERE id = NEW.shop_id;
  IF COALESCE(v_hub, false) AND auth.uid() IS NOT NULL AND NOT public.can_manage_catalog()
     AND NOT public.has_exact_role(ARRAY['WAREHOUSE_MANAGER', 'INVENTORY_MANAGER']) THEN
    RAISE EXCEPTION 'Grocery stock is managed by Oorulo only' USING ERRCODE = 'P0090';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS guard_hub_listings ON public.listings;
CREATE TRIGGER guard_hub_listings
  BEFORE INSERT ON public.listings
  FOR EACH ROW EXECUTE FUNCTION public.guard_hub_listings();
