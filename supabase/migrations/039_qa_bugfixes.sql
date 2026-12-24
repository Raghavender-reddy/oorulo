-- 039: QA bugfixes — restaurant listings RLS, cancelled pick tasks cleanup,
-- LOW_STOCK alert deduplication, radius sync, and product_variants read policy.

-- 1. BUG-003: Ensure restaurant owners can insert/update dishes in their own non-hub shop.
DROP POLICY IF EXISTS listings_insert_owner_or_admin ON public.listings;
CREATE POLICY listings_insert_owner_or_admin ON public.listings
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      COALESCE(is_featured, false) = false
      AND EXISTS (
        SELECT 1 FROM public.shops s
        WHERE s.id = listings.shop_id
          AND s.town_id = listings.town_id
          AND s.owner_id = auth.uid()
          AND COALESCE(s.is_hub, false) = false
          AND s.deleted_at IS NULL
      )
    )
    OR public.can_manage_catalog()
  );

DROP POLICY IF EXISTS listings_update_owner_or_admin ON public.listings;
CREATE POLICY listings_update_owner_or_admin ON public.listings
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = listings.shop_id
        AND s.owner_id = auth.uid()
        AND COALESCE(s.is_hub, false) = false
        AND s.deleted_at IS NULL
    )
    OR public.can_manage_catalog()
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = listings.shop_id
        AND s.owner_id = auth.uid()
        AND COALESCE(s.is_hub, false) = false
        AND s.deleted_at IS NULL
    )
    OR public.can_manage_catalog()
  );

-- 2. BUG-004: Remove un-handed-over pick tasks when an order is cancelled.
CREATE OR REPLACE FUNCTION public.trg_orders_sync_on_cancel()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res_id UUID;
BEGIN
  IF NEW.status = 'CANCELLED' AND OLD.status IS DISTINCT FROM 'CANCELLED' THEN
    FOR v_res_id IN
      SELECT id FROM public.inventory_reservations
      WHERE order_id = NEW.id AND status = 'ACTIVE'
      FOR UPDATE
    LOOP
      PERFORM public.release_stock_reservation_atomic(v_res_id);
    END LOOP;

    UPDATE public.order_fulfillments
    SET fulfillment_status = 'CANCELLED', updated_at = now()
    WHERE order_id = NEW.id
      AND fulfillment_status NOT IN ('DELIVERED', 'CANCELLED', 'REJECTED', 'FAILED');

    DELETE FROM public.order_pick_tasks
    WHERE order_id = NEW.id AND status <> 'HANDED_OVER';
  END IF;
  RETURN NEW;
END;
$$;

DELETE FROM public.order_pick_tasks pt
USING public.orders o
WHERE pt.order_id = o.id
  AND o.status = 'CANCELLED'
  AND pt.status <> 'HANDED_OVER';

-- 3. BUG-015: Deduplicate OPEN LOW_STOCK alerts and prevent future duplicates.
WITH ranked AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY COALESCE(town_id::text, ''), title, COALESCE(metadata->>'variant_id', '')
           ORDER BY created_at DESC
         ) AS rn
  FROM public.ops_alerts
  WHERE alert_type = 'LOW_STOCK' AND status = 'OPEN'
)
UPDATE public.ops_alerts a
SET status = 'RESOLVED',
    resolved_at = now(),
    resolution_note = 'Auto-deduplicated duplicate low-stock alert'
FROM ranked r
WHERE a.id = r.id AND r.rn > 1;

CREATE OR REPLACE FUNCTION public.trg_inventory_alert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_variant public.product_variants%ROWTYPE;
  v_warehouse public.warehouses%ROWTYPE;
BEGIN
  IF NEW.available_qty <= NEW.min_stock_threshold THEN
    IF EXISTS (
      SELECT 1 FROM public.ops_alerts
      WHERE alert_type = 'LOW_STOCK'
        AND status = 'OPEN'
        AND metadata->>'variant_id' = NEW.variant_id::text
    ) THEN
      RETURN NEW;
    END IF;

    SELECT * INTO v_variant FROM public.product_variants WHERE id = NEW.variant_id;
    SELECT * INTO v_warehouse FROM public.warehouses WHERE id = NEW.warehouse_id;

    PERFORM public.raise_ops_alert(
      'LOW_STOCK',
      CASE WHEN NEW.available_qty = 0 THEN 'HIGH' ELSE 'MEDIUM' END,
      'Low stock: ' || COALESCE(v_variant.variant_name, 'item'),
      'Available quantity is ' || NEW.available_qty || ' (threshold ' || NEW.min_stock_threshold || ') at ' ||
        COALESCE(v_warehouse.name, 'warehouse') || '.',
      NULL, NULL, NULL, v_warehouse.town_id,
      jsonb_build_object('variant_id', NEW.variant_id, 'available_qty', NEW.available_qty)
    );
  END IF;

  RETURN NEW;
END;
$$;

-- 4. BUG-016: Keep default_serviceability_radius_meters aligned with service_radius_meters.
INSERT INTO public.platform_settings (key, value)
SELECT 'default_serviceability_radius_meters', value
FROM public.platform_settings
WHERE key = 'service_radius_meters'
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

-- 5. BUG-021: Ensure warehouse/picker staff can read product_variants for Goods Receiving.
DROP POLICY IF EXISTS "Warehouse staff read variants" ON public.product_variants;
CREATE POLICY "Warehouse staff read variants" ON public.product_variants
  FOR SELECT TO authenticated
  USING (
    public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'CATALOG_MANAGER', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER', 'PICKER_PACKER'])
  );

NOTIFY pgrst, 'reload schema';
