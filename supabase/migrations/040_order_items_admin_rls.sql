-- 040: Allow order-management staff (SUPER_ADMIN, ADMIN, OPERATIONS_MANAGER, etc.)
-- to read order_items via public.can_manage_orders() so Admin Order Desk loads items
-- and packing checkboxes work properly.

DROP POLICY IF EXISTS "Order managers read order_items" ON public.order_items;
CREATE POLICY "Order managers read order_items" ON public.order_items
  FOR SELECT TO authenticated
  USING (
    public.can_manage_orders()
    OR EXISTS (
      SELECT 1 FROM public.order_fulfillments f
      JOIN public.delivery_run_fulfillments drf ON drf.fulfillment_id = f.id
      JOIN public.delivery_runs r ON r.id = drf.run_id
      JOIN public.delivery_partners dp ON dp.id = r.delivery_partner_id
      WHERE f.order_id = order_items.order_id
        AND dp.user_id = auth.uid()
    )
  );

NOTIFY pgrst, 'reload schema';
