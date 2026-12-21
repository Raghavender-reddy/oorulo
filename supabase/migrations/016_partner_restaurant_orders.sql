-- ============================================================================
-- 016: let a hub order contain dishes from partner restaurants of the same town
-- ============================================================================
-- Business rule: one hub per town sells groceries; partner restaurants are separate delivery
-- legs inside the same order (one delivery fee). create_order_atomic_v2 (014) rejected every
-- listing that is not the hub's own ("One or more items are not sold by OoruLo") and rewrote
-- every item's shop to the hub, so partner dishes could never be ordered.
--
-- This patches only those two spots, in place, so the rest of the function is untouched.
-- It fails loudly (and changes nothing) if the function text is not what 014 created.
-- ============================================================================

DO $patch$
DECLARE
  v_def TEXT;
  v_new TEXT;
  v_old_guard TEXT := E'    IF v_is_hub AND v_listing.shop_id <> p_primary_shop_id THEN\n      RAISE EXCEPTION ''One or more items are not sold by OoruLo'' USING ERRCODE = ''P0003'';\n    END IF;';
  v_new_guard TEXT := E'    IF v_is_hub AND v_listing.shop_id <> p_primary_shop_id AND NOT EXISTS (\n      SELECT 1 FROM public.shops rs\n       WHERE rs.id = v_listing.shop_id\n         AND rs.town_id = p_town_id\n         AND rs.is_hub = false\n         AND rs.deleted_at IS NULL\n         AND rs.is_open = true\n         AND (rs.category ILIKE ''%restaurant%'' OR rs.category ILIKE ''%food%'' OR rs.category ILIKE ''%kitchen%'')\n    ) THEN\n      RAISE EXCEPTION ''One or more items are not sold by OoruLo'' USING ERRCODE = ''P0003'';\n    END IF;';
  v_old_shop TEXT := E'    IF v_is_hub THEN\n      v_shop_id := p_primary_shop_id;\n    END IF;';
  v_new_shop TEXT := E'    IF v_is_hub AND NOT (v_service_slug = ''food'' AND v_listing.shop_id <> p_primary_shop_id) THEN\n      v_shop_id := p_primary_shop_id;\n    ELSIF v_is_hub THEN\n      v_shop_id := v_listing.shop_id;\n    END IF;';
BEGIN
  SELECT pg_get_functiondef(p.oid)
    INTO v_def
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'create_order_atomic_v2'
   LIMIT 1;

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'create_order_atomic_v2 not found';
  END IF;

  -- Already patched: nothing to do.
  IF position('rs.is_hub = false' IN v_def) > 0 THEN
    RETURN;
  END IF;

  IF position(v_old_guard IN v_def) = 0 OR position(v_old_shop IN v_def) = 0 THEN
    RAISE EXCEPTION 'create_order_atomic_v2 does not match the expected 014 text; patch by hand';
  END IF;

  v_new := replace(replace(v_def, v_old_guard, v_new_guard), v_old_shop, v_new_shop);
  EXECUTE v_new;
END
$patch$;
