-- ============================================================================
-- OORULO PRD — REORDER, SUPPLIERS & STOCK COUNTS
--   R-INV-06  Target stock level + daily to-buy list
--   R-INV-07  Stock count sheet and variance posting
--   R-INV-10  Supplier name and cost per unit on stock-in
-- ============================================================================

ALTER TABLE public.inventory
  ADD COLUMN IF NOT EXISTS target_stock_level INT NOT NULL DEFAULT 0;

ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS supplier_name TEXT,
  ADD COLUMN IF NOT EXISTS cost_paise BIGINT;

CREATE OR REPLACE FUNCTION public.get_to_buy_list(p_town_id UUID DEFAULT NULL)
RETURNS TABLE (
  variant_id UUID,
  title TEXT,
  sku TEXT,
  warehouse_name TEXT,
  available_qty INT,
  low_stock_threshold INT,
  target_stock_level INT,
  suggested_qty INT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    i.variant_id,
    pv.variant_name,
    pv.sku,
    w.name,
    i.available_qty,
    i.min_stock_threshold,
    i.target_stock_level,
    GREATEST(i.target_stock_level - i.available_qty, 0)
  FROM public.inventory i
  JOIN public.product_variants pv ON pv.id = i.variant_id
  JOIN public.warehouses w ON w.id = i.warehouse_id
  WHERE pv.is_active = true
    AND i.available_qty <= i.min_stock_threshold
    AND i.target_stock_level > i.min_stock_threshold
    AND (p_town_id IS NULL OR w.town_id = p_town_id OR w.is_central = true)
  ORDER BY (i.available_qty - i.min_stock_threshold) ASC, pv.variant_name ASC;
$$;

GRANT EXECUTE ON FUNCTION public.get_to_buy_list(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_inventory_targets(
  p_inventory_id UUID,
  p_min_stock_threshold INT,
  p_target_stock_level INT
)
RETURNS public.inventory
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.inventory%ROWTYPE;
BEGIN
  IF NOT public.has_exact_role(ARRAY[
    'SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER', 'CATALOG_MANAGER'
  ]) THEN
    RAISE EXCEPTION 'Unauthorized inventory target change' USING ERRCODE = '42501';
  END IF;
  IF p_min_stock_threshold < 0 OR p_target_stock_level < 0 THEN
    RAISE EXCEPTION 'Stock levels cannot be negative' USING ERRCODE = 'P0002';
  END IF;
  IF p_target_stock_level < p_min_stock_threshold THEN
    RAISE EXCEPTION 'Target level cannot be below the low-stock level' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.inventory
  SET min_stock_threshold = p_min_stock_threshold,
      target_stock_level = p_target_stock_level,
      updated_at = now()
  WHERE id = p_inventory_id
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory row not found' USING ERRCODE = 'P0004';
  END IF;

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_inventory_targets(UUID, INT, INT) TO authenticated;

-- ----------------------------------------------------------------------------
-- STOCK COUNTS (R-INV-07)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stock_counts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
  category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'POSTED', 'CANCELLED')),
  counted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  posted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.stock_count_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  count_id UUID NOT NULL REFERENCES public.stock_counts(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
  recorded_qty INT NOT NULL CHECK (recorded_qty >= 0),
  counted_qty INT CHECK (counted_qty >= 0),
  variance_qty INT GENERATED ALWAYS AS (COALESCE(counted_qty, recorded_qty) - recorded_qty) STORED,
  UNIQUE (count_id, variant_id)
);

ALTER TABLE public.stock_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_count_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Inventory staff manage stock counts" ON public.stock_counts;
CREATE POLICY "Inventory staff manage stock counts" ON public.stock_counts
  FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER']));

DROP POLICY IF EXISTS "Inventory staff manage stock count items" ON public.stock_count_items;
CREATE POLICY "Inventory staff manage stock count items" ON public.stock_count_items
  FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER']));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.stock_counts, public.stock_count_items TO authenticated;

CREATE OR REPLACE FUNCTION public.start_stock_count(
  p_warehouse_id UUID,
  p_category_id UUID DEFAULT NULL
)
RETURNS public.stock_counts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count public.stock_counts%ROWTYPE;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER']) THEN
    RAISE EXCEPTION 'Unauthorized stock count' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.stock_counts (warehouse_id, category_id, counted_by)
  VALUES (p_warehouse_id, p_category_id, auth.uid())
  RETURNING * INTO v_count;

  INSERT INTO public.stock_count_items (count_id, variant_id, recorded_qty, counted_qty)
  SELECT v_count.id, i.variant_id, i.available_qty, i.available_qty
  FROM public.inventory i
  JOIN public.product_variants pv ON pv.id = i.variant_id
  JOIN public.products p ON p.id = pv.product_id
  WHERE i.warehouse_id = p_warehouse_id
    AND pv.is_active = true
    AND (p_category_id IS NULL OR p.category_id = p_category_id);

  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.start_stock_count(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.post_stock_count(p_count_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count public.stock_counts%ROWTYPE;
  r RECORD;
  v_posted INT := 0;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'INVENTORY_MANAGER']) THEN
    RAISE EXCEPTION 'Unauthorized stock count posting' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_count FROM public.stock_counts WHERE id = p_count_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stock count not found' USING ERRCODE = 'P0004';
  END IF;
  IF v_count.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'This stock count is already %', v_count.status USING ERRCODE = 'P0004';
  END IF;

  FOR r IN
    SELECT * FROM public.stock_count_items
    WHERE count_id = p_count_id AND counted_qty IS NOT NULL AND variance_qty <> 0
  LOOP
    UPDATE public.inventory
    SET physical_qty = GREATEST(0, physical_qty + r.variance_qty), updated_at = now()
    WHERE warehouse_id = v_count.warehouse_id AND variant_id = r.variant_id;

    INSERT INTO public.stock_movements (
      warehouse_id, variant_id, movement_type, qty_delta,
      previous_qty, new_qty, reason, updated_by
    )
    VALUES (
      v_count.warehouse_id, r.variant_id, 'ADJUSTMENT', r.variance_qty,
      r.recorded_qty, r.recorded_qty + r.variance_qty,
      COALESCE(NULLIF(trim(p_notes), ''), 'Stock count variance'), auth.uid()
    );

    INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (
      auth.uid(), 'STOCK_COUNT_VARIANCE', 'inventory', r.variant_id::text,
      jsonb_build_object('count_id', p_count_id, 'variance_qty', r.variance_qty)
    );

    v_posted := v_posted + 1;
  END LOOP;

  UPDATE public.stock_counts
  SET status = 'POSTED', approved_by = auth.uid(), posted_at = now(),
      notes = COALESCE(NULLIF(trim(p_notes), ''), notes)
  WHERE id = p_count_id;

  RETURN v_posted;
END;
$$;

GRANT EXECUTE ON FUNCTION public.post_stock_count(UUID, TEXT) TO authenticated;
