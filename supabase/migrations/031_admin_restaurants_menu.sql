-- Admin: restaurants (every shop that is not the hub) and their dishes.

CREATE OR REPLACE FUNCTION public.admin_restaurants(p_town_id UUID DEFAULT NULL)
RETURNS TABLE (id UUID, name TEXT, phone TEXT, address_line TEXT, is_open BOOLEAN, is_verified BOOLEAN,
               opens_at TIME, closes_at TIME, dish_count BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_manage_catalog() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT s.id, s.name, s.phone_whatsapp, s.address_line, s.is_open, s.is_verified, s.opens_at, s.closes_at,
         (SELECT COUNT(*) FROM public.listings l WHERE l.shop_id = s.id AND l.deleted_at IS NULL)
    FROM public.shops s
   WHERE COALESCE(s.is_hub, false) = false AND (p_town_id IS NULL OR s.town_id = p_town_id)
   ORDER BY s.name;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_restaurants(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_restaurant(p_shop UUID, p_open BOOLEAN, p_verified BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_manage_catalog() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  UPDATE public.shops SET is_open = p_open, is_verified = p_verified, updated_at = now()
   WHERE id = p_shop AND COALESCE(is_hub, false) = false;
  IF NOT FOUND THEN RAISE EXCEPTION 'Restaurant not found' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.log_audit_event('SET_RESTAURANT', 'shop', p_shop::text, NULL,
    jsonb_build_object('open', p_open, 'verified', p_verified));
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_set_restaurant(UUID, BOOLEAN, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_menu(p_shop UUID)
RETURNS TABLE (id UUID, title TEXT, category TEXT, price_paise BIGINT, is_available BOOLEAN)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_manage_catalog() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT l.id, l.title, l.category, l.price_paise, l.is_available
    FROM public.listings l WHERE l.shop_id = p_shop AND l.deleted_at IS NULL ORDER BY l.category, l.title;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_menu(UUID) TO authenticated;

-- p_dish NULL creates a new dish; otherwise edits it.
CREATE OR REPLACE FUNCTION public.admin_save_dish(
  p_shop UUID, p_dish UUID, p_title TEXT, p_category TEXT, p_price_paise BIGINT, p_available BOOLEAN
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_town UUID;
  v_id UUID;
BEGIN
  IF NOT public.can_manage_catalog() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  IF p_title IS NULL OR trim(p_title) = '' THEN RAISE EXCEPTION 'Dish name is required' USING ERRCODE = 'P0080'; END IF;
  IF p_price_paise IS NULL OR p_price_paise < 0 THEN RAISE EXCEPTION 'Price must be zero or more' USING ERRCODE = 'P0081'; END IF;
  SELECT town_id INTO v_town FROM public.shops WHERE id = p_shop AND COALESCE(is_hub, false) = false;
  IF v_town IS NULL THEN RAISE EXCEPTION 'Restaurant not found' USING ERRCODE = 'P0002'; END IF;
  IF p_dish IS NULL THEN
    INSERT INTO public.listings (shop_id, town_id, listing_type, title, category, price_paise, unit_label, stock_qty, is_available)
    VALUES (p_shop, v_town, 'PRODUCT', trim(p_title), COALESCE(NULLIF(trim(p_category), ''), 'Food'),
            p_price_paise, '1 plate', 999, COALESCE(p_available, true))
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.listings
       SET title = trim(p_title), category = COALESCE(NULLIF(trim(p_category), ''), category),
           price_paise = p_price_paise, mrp_paise = NULL, is_available = COALESCE(p_available, is_available),
           updated_at = now()
     WHERE id = p_dish AND shop_id = p_shop AND deleted_at IS NULL
     RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Dish not found' USING ERRCODE = 'P0002'; END IF;
  END IF;
  RETURN v_id;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_save_dish(UUID, UUID, TEXT, TEXT, BIGINT, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_delete_dish(p_dish UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_manage_catalog() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  UPDATE public.listings SET deleted_at = now(), is_available = false, updated_at = now() WHERE id = p_dish;
END;
$$;
GRANT EXECUTE ON FUNCTION public.admin_delete_dish(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
