-- One store per town: the hub shop and its warehouse share one saved location.

CREATE OR REPLACE FUNCTION public.get_store_location(p_town_id UUID DEFAULT NULL)
RETURNS TABLE (lat DOUBLE PRECISION, lng DOUBLE PRECISION)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT ST_Y(COALESCE(s.location, t.center)::geometry), ST_X(COALESCE(s.location, t.center)::geometry)
  FROM public.shops s
  LEFT JOIN public.towns t ON t.id = s.town_id
  WHERE s.is_hub = true AND (p_town_id IS NULL OR s.town_id = p_town_id)
    AND public.can_manage_rules()
  LIMIT 1;
$$;
GRANT EXECUTE ON FUNCTION public.get_store_location(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_store_location(p_town_id UUID, p_lat DOUBLE PRECISION, p_lng DOUBLE PRECISION)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_count INT;
  v_point GEOGRAPHY;
BEGIN
  IF NOT public.can_manage_rules() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Invalid location' USING ERRCODE = '22023';
  END IF;
  v_point := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography;
  UPDATE public.shops SET location = v_point
   WHERE is_hub = true AND (p_town_id IS NULL OR town_id = p_town_id);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  UPDATE public.warehouses SET location = v_point
   WHERE town_id = p_town_id AND p_town_id IS NOT NULL;
  PERFORM public.log_audit_event('STORE_LOCATION_SET', 'shop', 'hub', p_town_id,
    jsonb_build_object('lat', p_lat, 'lng', p_lng));
  RETURN v_count;
END;
$$;
GRANT EXECUTE ON FUNCTION public.set_store_location(UUID, DOUBLE PRECISION, DOUBLE PRECISION) TO authenticated;

NOTIFY pgrst, 'reload schema';
