-- Gives the tracking screen the shop and delivery pins for an order.
-- Only the buyer of the order (or staff who manage orders) can read them.

CREATE OR REPLACE FUNCTION public.get_order_map(p_order_id UUID)
RETURNS TABLE (
  delivery_lat DOUBLE PRECISION,
  delivery_lng DOUBLE PRECISION,
  shop_name TEXT,
  shop_lat DOUBLE PRECISION,
  shop_lng DOUBLE PRECISION
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    ST_Y(o.delivery_location::geometry),
    ST_X(o.delivery_location::geometry),
    s.name,
    ST_Y(s.location::geometry),
    ST_X(s.location::geometry)
  FROM public.orders o
  JOIN public.shops s ON s.id = o.shop_id
  WHERE o.id = p_order_id
    AND (o.buyer_id = auth.uid() OR public.can_manage_orders());
$$;
REVOKE ALL ON FUNCTION public.get_order_map(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_order_map(UUID) TO authenticated;
