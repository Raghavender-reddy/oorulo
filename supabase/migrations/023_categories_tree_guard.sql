-- REQ-13: category tree helpers, safe delete, move products, "Other" holding place.

-- Parent/child already exists (parent_id, sort_order, is_active). is_active is the hide switch.

INSERT INTO public.categories (name, slug, is_active, sort_order, match_terms)
VALUES ('Other', 'other', true, 9990, ARRAY[]::text[])
ON CONFLICT (slug) DO NOTHING;

-- Products per category (own products only), for the admin tree.
CREATE OR REPLACE FUNCTION public.category_product_counts()
RETURNS TABLE (category_id UUID, product_count BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.category_id, COUNT(*)::bigint
  FROM public.products p
  WHERE p.category_id IS NOT NULL
  GROUP BY p.category_id;
$$;
GRANT EXECUTE ON FUNCTION public.category_product_counts() TO authenticated;

-- Move every product from one category to another; returns the count moved.
CREATE OR REPLACE FUNCTION public.move_category_products(p_from UUID, p_to UUID)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_count INT;
BEGIN
  IF NOT public.can_manage_catalog() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_from = p_to THEN
    RAISE EXCEPTION 'Pick a different category to move to' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.categories WHERE id = p_to) THEN
    RAISE EXCEPTION 'Target category not found' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.products SET category_id = p_to WHERE category_id = p_from;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
GRANT EXECUTE ON FUNCTION public.move_category_products(UUID, UUID) TO authenticated;

-- The server refuses to delete a category that still holds products or sub-categories.
CREATE OR REPLACE FUNCTION public.trg_block_category_delete()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_products INT;
  v_children INT;
BEGIN
  SELECT COUNT(*) INTO v_products FROM public.products WHERE category_id = OLD.id;
  SELECT COUNT(*) INTO v_children FROM public.categories WHERE parent_id = OLD.id;
  IF v_products > 0 THEN
    RAISE EXCEPTION 'CATEGORY_HAS_PRODUCTS: % products still in this category', v_products
      USING ERRCODE = 'P0020';
  END IF;
  IF v_children > 0 THEN
    RAISE EXCEPTION 'CATEGORY_HAS_CHILDREN: % sub-categories still inside', v_children
      USING ERRCODE = 'P0021';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS block_category_delete ON public.categories;
CREATE TRIGGER block_category_delete
  BEFORE DELETE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.trg_block_category_delete();

NOTIFY pgrst, 'reload schema';
