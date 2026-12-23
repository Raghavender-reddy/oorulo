-- get_order_map v2: shop pin falls back to the town's warehouse, then the town
-- centre when the hub shop has no saved location. Also returns the distance
-- between the shop and the delivery address in metres.

DROP FUNCTION IF EXISTS public.get_order_map(UUID);

CREATE OR REPLACE FUNCTION public.get_order_map(p_order_id UUID)
RETURNS TABLE (
  delivery_lat DOUBLE PRECISION,
  delivery_lng DOUBLE PRECISION,
  shop_name TEXT,
  shop_lat DOUBLE PRECISION,
  shop_lng DOUBLE PRECISION,
  distance_m DOUBLE PRECISION
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH base AS (
    SELECT
      o.delivery_location AS dloc,
      s.name AS sname,
      COALESCE(
        s.location,
        (SELECT w.location FROM public.warehouses w
          WHERE w.town_id = s.town_id AND w.location IS NOT NULL
          ORDER BY w.is_operational DESC, w.created_at LIMIT 1),
        (SELECT t.center FROM public.towns t WHERE t.id = s.town_id)
      ) AS sloc
    FROM public.orders o
    JOIN public.shops s ON s.id = o.shop_id
    WHERE o.id = p_order_id
      AND (o.buyer_id = auth.uid() OR public.can_manage_orders())
  )
  SELECT
    ST_Y(dloc::geometry), ST_X(dloc::geometry),
    sname,
    ST_Y(sloc::geometry), ST_X(sloc::geometry),
    CASE WHEN dloc IS NOT NULL AND sloc IS NOT NULL
      THEN ST_Distance(dloc::geography, sloc::geography) END
  FROM base;
$$;
REVOKE ALL ON FUNCTION public.get_order_map(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_order_map(UUID) TO authenticated;
