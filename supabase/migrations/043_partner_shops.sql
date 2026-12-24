-- Partner shops for every service: food, pharmacy, electronics, home services.
-- A partner is a shop whose category names its service. The owner logs in with
-- phone and password and manages the items from the same owner screen.

CREATE OR REPLACE FUNCTION public.admin_create_partner(
  p_service TEXT,
  p_owner_phone TEXT, p_owner_name TEXT, p_password TEXT,
  p_name TEXT, p_address TEXT, p_town_id UUID
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, extensions AS $$
DECLARE
  v_shop UUID;
  v_category TEXT;
BEGIN
  IF NOT public.can_manage_catalog() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  v_category := CASE lower(COALESCE(p_service, ''))
    WHEN 'food' THEN 'Restaurant'
    WHEN 'pharmacy' THEN 'Pharmacy'
    WHEN 'electronics' THEN 'Electronics'
    WHEN 'home_services' THEN 'Home Services'
    ELSE NULL END;
  IF v_category IS NULL THEN RAISE EXCEPTION 'Pick a service' USING ERRCODE = 'P0065'; END IF;
  v_shop := public.admin_create_restaurant(p_owner_phone, p_owner_name, p_password, p_name, p_address, p_town_id);
  UPDATE public.shops SET category = v_category WHERE id = v_shop;
  RETURN v_shop;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_create_partner(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) TO authenticated;

DROP FUNCTION IF EXISTS public.admin_restaurants(UUID);
CREATE OR REPLACE FUNCTION public.admin_restaurants(p_town_id UUID DEFAULT NULL)
RETURNS TABLE (id UUID, name TEXT, phone TEXT, address_line TEXT, is_open BOOLEAN, is_verified BOOLEAN,
               opens_at TIME, closes_at TIME, dish_count BIGINT, owner_id UUID, category TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_manage_catalog() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT s.id, s.name, s.phone_whatsapp, s.address_line, s.is_open, s.is_verified, s.opens_at, s.closes_at,
         (SELECT COUNT(*) FROM public.listings l WHERE l.shop_id = s.id AND l.deleted_at IS NULL), s.owner_id,
         s.category
    FROM public.shops s
   WHERE COALESCE(s.is_hub, false) = false AND s.deleted_at IS NULL AND (p_town_id IS NULL OR s.town_id = p_town_id)
   ORDER BY s.name;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_restaurants(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
