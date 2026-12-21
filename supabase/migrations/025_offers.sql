-- REQ-15: offers (item discount, cart discount, banner), server-applied discount, conflict rule.
-- Old banners/coupons tables are untouched. Active banners are copied into offers.

CREATE TABLE IF NOT EXISTS public.offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  town_id UUID REFERENCES public.towns(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('PERCENT_OFF', 'AMOUNT_OFF', 'CART_PERCENT', 'CART_AMOUNT', 'BANNER')),
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 120),
  value INT NOT NULL DEFAULT 0 CHECK (value >= 0),            -- percent (1-90) or paise
  min_cart_paise BIGINT NOT NULL DEFAULT 0 CHECK (min_cart_paise >= 0),
  image_url TEXT,
  link_url TEXT,
  starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'LIVE' CHECK (status IN ('LIVE', 'PAUSED')),
  stackable BOOLEAN NOT NULL DEFAULT false,
  sort_order INT NOT NULL DEFAULT 0,
  legacy_banner_id UUID UNIQUE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR ends_at > starts_at),
  CHECK (kind <> 'PERCENT_OFF' OR value BETWEEN 1 AND 90),
  CHECK (kind <> 'CART_PERCENT' OR value BETWEEN 1 AND 90),
  CHECK (kind NOT IN ('AMOUNT_OFF', 'CART_AMOUNT') OR value > 0),
  CHECK (kind <> 'BANNER' OR image_url IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS public.offer_targets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id UUID NOT NULL REFERENCES public.offers(id) ON DELETE CASCADE,
  listing_id UUID REFERENCES public.listings(id) ON DELETE CASCADE,
  category_id UUID REFERENCES public.categories(id) ON DELETE CASCADE,
  CHECK ((listing_id IS NOT NULL)::int + (category_id IS NOT NULL)::int = 1)
);
CREATE INDEX IF NOT EXISTS idx_offer_targets_offer ON public.offer_targets (offer_id);
CREATE INDEX IF NOT EXISTS idx_offer_targets_listing ON public.offer_targets (listing_id);

ALTER TABLE public.offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offer_targets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Catalog staff read offers" ON public.offers;
CREATE POLICY "Catalog staff read offers" ON public.offers FOR SELECT USING (public.can_manage_catalog());
DROP POLICY IF EXISTS "Catalog staff read offer targets" ON public.offer_targets;
CREATE POLICY "Catalog staff read offer targets" ON public.offer_targets FOR SELECT USING (public.can_manage_catalog());

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (discount_paise >= 0);

-- Backfill: current active banners become banner offers (old table stays as it is).
INSERT INTO public.offers (town_id, kind, title, image_url, link_url, starts_at, ends_at, status, sort_order, legacy_banner_id, created_by)
SELECT b.town_id, 'BANNER', b.title, b.image_url, b.link_url, b.starts_at, b.ends_at, 'LIVE', b.sort_order, b.id, b.created_by
FROM public.banners b
WHERE b.is_active = true
ON CONFLICT (legacy_banner_id) DO NOTHING;

-- Words that put a listing in a category: its name and match words (exact, lower case).
CREATE OR REPLACE FUNCTION public.category_terms(p_category_id UUID)
RETURNS TEXT[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT ARRAY(
    SELECT DISTINCT lower(trim(t)) FROM (
      SELECT c.name AS t FROM public.categories c WHERE c.id = p_category_id
      UNION ALL
      SELECT unnest(COALESCE(c.match_terms, ARRAY[]::text[])) FROM public.categories c WHERE c.id = p_category_id
    ) x WHERE trim(t) <> ''
  );
$$;

-- Offers the customer may see right now.
CREATE OR REPLACE FUNCTION public.live_offers(p_town_id UUID DEFAULT NULL)
RETURNS TABLE (
  id UUID, kind TEXT, title TEXT, value INT, min_cart_paise BIGINT,
  image_url TEXT, link_url TEXT, sort_order INT,
  listing_ids UUID[], category_terms TEXT[]
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.id, o.kind, o.title, o.value, o.min_cart_paise, o.image_url, o.link_url, o.sort_order,
         COALESCE((SELECT array_agg(t.listing_id) FROM public.offer_targets t WHERE t.offer_id = o.id AND t.listing_id IS NOT NULL), ARRAY[]::uuid[]),
         COALESCE((SELECT array_agg(DISTINCT term) FROM public.offer_targets t,
                     LATERAL unnest(public.category_terms(t.category_id)) AS term
                   WHERE t.offer_id = o.id AND t.category_id IS NOT NULL), ARRAY[]::text[])
  FROM public.offers o
  WHERE o.status = 'LIVE'
    AND o.starts_at <= now()
    AND (o.ends_at IS NULL OR o.ends_at > now())
    AND (p_town_id IS NULL OR o.town_id IS NULL OR o.town_id = p_town_id)
  ORDER BY o.sort_order, o.created_at;
$$;
GRANT EXECUTE ON FUNCTION public.live_offers(UUID) TO anon, authenticated;

-- Title of an existing offer that clashes with the one being saved, or NULL.
CREATE OR REPLACE FUNCTION public.find_offer_conflict(
  p_offer_id UUID, p_kind TEXT, p_starts TIMESTAMPTZ, p_ends TIMESTAMPTZ,
  p_listing_ids UUID[], p_category_ids UUID[], p_stackable BOOLEAN
) RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_title TEXT;
  v_item BOOLEAN := p_kind IN ('PERCENT_OFF', 'AMOUNT_OFF');
  v_cart BOOLEAN := p_kind IN ('CART_PERCENT', 'CART_AMOUNT');
BEGIN
  IF p_stackable OR p_kind = 'BANNER' THEN RETURN NULL; END IF;
  SELECT o.title INTO v_title
  FROM public.offers o
  WHERE o.id IS DISTINCT FROM p_offer_id
    AND o.status = 'LIVE'
    AND NOT o.stackable
    AND tstzrange(o.starts_at, COALESCE(o.ends_at, 'infinity'), '[)') && tstzrange(p_starts, COALESCE(p_ends, 'infinity'), '[)')
    AND (
      (v_cart AND o.kind IN ('CART_PERCENT', 'CART_AMOUNT'))
      OR (v_item AND o.kind IN ('PERCENT_OFF', 'AMOUNT_OFF') AND EXISTS (
        SELECT 1 FROM public.offer_targets t
        WHERE t.offer_id = o.id AND (
          t.listing_id = ANY(COALESCE(p_listing_ids, ARRAY[]::uuid[]))
          OR t.category_id = ANY(COALESCE(p_category_ids, ARRAY[]::uuid[]))
        )
      ))
    )
  LIMIT 1;
  RETURN v_title;
END;
$$;

-- Create or change an offer in one step. Refuses a clash and says which offer it clashes with.
CREATE OR REPLACE FUNCTION public.save_offer(
  p_offer_id UUID, p_kind TEXT, p_title TEXT, p_value INT, p_min_cart_paise BIGINT,
  p_image_url TEXT, p_link_url TEXT, p_starts TIMESTAMPTZ, p_ends TIMESTAMPTZ,
  p_status TEXT, p_town_id UUID, p_listing_ids UUID[], p_category_ids UUID[]
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id UUID := p_offer_id;
  v_clash TEXT;
BEGIN
  IF NOT public.can_manage_catalog() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_kind IN ('PERCENT_OFF', 'AMOUNT_OFF')
     AND COALESCE(cardinality(p_listing_ids), 0) + COALESCE(cardinality(p_category_ids), 0) = 0 THEN
    RAISE EXCEPTION 'Pick at least one product or category' USING ERRCODE = 'P0031';
  END IF;
  IF p_status = 'LIVE' THEN
    v_clash := public.find_offer_conflict(p_offer_id, p_kind, COALESCE(p_starts, now()), p_ends, p_listing_ids, p_category_ids, false);
    IF v_clash IS NOT NULL THEN
      RAISE EXCEPTION 'OFFER_CONFLICT: %', v_clash USING ERRCODE = 'P0030';
    END IF;
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO public.offers (town_id, kind, title, value, min_cart_paise, image_url, link_url, starts_at, ends_at, status, created_by)
    VALUES (p_town_id, p_kind, trim(p_title), p_value, COALESCE(p_min_cart_paise, 0), NULLIF(p_image_url, ''), NULLIF(p_link_url, ''),
            COALESCE(p_starts, now()), p_ends, p_status, auth.uid())
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.offers SET
      town_id = p_town_id, kind = p_kind, title = trim(p_title), value = p_value,
      min_cart_paise = COALESCE(p_min_cart_paise, 0), image_url = NULLIF(p_image_url, ''), link_url = NULLIF(p_link_url, ''),
      starts_at = COALESCE(p_starts, starts_at), ends_at = p_ends, status = p_status
    WHERE id = v_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Offer not found' USING ERRCODE = 'P0002';
    END IF;
    DELETE FROM public.offer_targets WHERE offer_id = v_id;
  END IF;

  INSERT INTO public.offer_targets (offer_id, listing_id)
    SELECT v_id, x FROM unnest(COALESCE(p_listing_ids, ARRAY[]::uuid[])) AS x;
  INSERT INTO public.offer_targets (offer_id, category_id)
    SELECT v_id, x FROM unnest(COALESCE(p_category_ids, ARRAY[]::uuid[])) AS x;
  RETURN v_id;
END;
$$;
GRANT EXECUTE ON FUNCTION public.save_offer(UUID, TEXT, TEXT, INT, BIGINT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID, UUID[], UUID[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_offer(p_offer_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_manage_catalog() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.offers WHERE id = p_offer_id;
END;
$$;
GRANT EXECUTE ON FUNCTION public.delete_offer(UUID) TO authenticated;

-- The discount for a cart, worked out on the server from live offers and current listing prices.
CREATE OR REPLACE FUNCTION public.offer_discounts(p_items JSONB)
RETURNS TABLE (item_discount_paise BIGINT, cart_discount_paise BIGINT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_item JSONB;
  v_listing RECORD;
  v_qty INT;
  v_unit BIGINT;
  v_best BIGINT;
  v_items BIGINT := 0;
  v_subtotal BIGINT := 0;
  v_cart BIGINT := 0;
  o RECORD;
BEGIN
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := COALESCE((v_item->>'qty')::int, 0);
    SELECT l.id, l.price_paise, lower(trim(l.category)) AS cat INTO v_listing
      FROM public.listings l WHERE l.id = (v_item->>'listing_id')::uuid;
    IF NOT FOUND OR v_qty <= 0 THEN CONTINUE; END IF;
    v_subtotal := v_subtotal + v_listing.price_paise * v_qty;

    v_best := 0;
    FOR o IN
      SELECT lo.kind, lo.value FROM public.live_offers(NULL) lo
      WHERE lo.kind IN ('PERCENT_OFF', 'AMOUNT_OFF')
        AND (v_listing.id = ANY(lo.listing_ids) OR v_listing.cat = ANY(lo.category_terms))
    LOOP
      v_unit := CASE o.kind
        WHEN 'PERCENT_OFF' THEN floor(v_listing.price_paise * o.value / 100.0)::bigint
        ELSE LEAST(o.value::bigint, v_listing.price_paise) END;
      v_best := GREATEST(v_best, v_unit);
    END LOOP;
    v_items := v_items + v_best * v_qty;
  END LOOP;

  FOR o IN
    SELECT lo.kind, lo.value, lo.min_cart_paise FROM public.live_offers(NULL) lo
    WHERE lo.kind IN ('CART_PERCENT', 'CART_AMOUNT')
  LOOP
    IF (v_subtotal - v_items) >= o.min_cart_paise THEN
      v_cart := GREATEST(v_cart, CASE o.kind
        WHEN 'CART_PERCENT' THEN floor((v_subtotal - v_items) * o.value / 100.0)::bigint
        ELSE LEAST(o.value::bigint, v_subtotal - v_items) END);
    END IF;
  END LOOP;

  item_discount_paise := v_items;
  cart_discount_paise := v_cart;
  RETURN NEXT;
END;
$$;
GRANT EXECUTE ON FUNCTION public.offer_discounts(JSONB) TO authenticated;

-- Totals keep the discount that was charged.
CREATE OR REPLACE FUNCTION public.recalculate_order_totals(p_order_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_subtotal BIGINT;
BEGIN
  SELECT COALESCE(SUM(line_total_paise), 0) INTO v_subtotal
  FROM public.order_items
  WHERE order_id = p_order_id AND is_removed = false;

  UPDATE public.orders
  SET subtotal_paise = v_subtotal,
      total_paise = GREATEST(0, v_subtotal - LEAST(discount_paise, v_subtotal) + delivery_fee_paise),
      updated_at = now()
  WHERE id = p_order_id;
END;
$$;

-- create_order_v5 = create_order_v4 plus the offer discount. v4 stays as it is.
CREATE OR REPLACE FUNCTION public.create_order_v5(
  p_town_id UUID,
  p_payment_method public.payment_method,
  p_device_lat DOUBLE PRECISION,
  p_device_lng DOUBLE PRECISION,
  p_device_accuracy_m DOUBLE PRECISION,
  p_drop_lat DOUBLE PRECISION,
  p_drop_lng DOUBLE PRECISION,
  p_delivery_address TEXT,
  p_buyer_phone TEXT,
  p_items JSONB,
  p_notes TEXT DEFAULT NULL,
  p_coupon_code TEXT DEFAULT NULL,
  p_address_id UUID DEFAULT NULL,
  p_service_slot TEXT DEFAULT NULL,
  p_receiver_name TEXT DEFAULT NULL,
  p_receiver_phone TEXT DEFAULT NULL,
  p_idempotency_key UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_result JSONB;
  v_order_id UUID;
  v_item BIGINT;
  v_cart BIGINT;
  v_discount BIGINT;
  v_total BIGINT;
BEGIN
  v_result := public.create_order_v4(
    p_town_id, p_payment_method, p_device_lat, p_device_lng, p_device_accuracy_m,
    p_drop_lat, p_drop_lng, p_delivery_address, p_buyer_phone, p_items,
    p_notes, p_coupon_code, p_address_id, p_service_slot, p_receiver_name, p_receiver_phone,
    p_idempotency_key
  );
  IF COALESCE((v_result->>'duplicate')::boolean, false) THEN
    RETURN v_result;
  END IF;
  v_order_id := (v_result->>'id')::uuid;

  SELECT d.item_discount_paise, d.cart_discount_paise INTO v_item, v_cart FROM public.offer_discounts(p_items) d;
  v_discount := COALESCE(v_item, 0) + COALESCE(v_cart, 0);

  UPDATE public.orders
     SET discount_paise = LEAST(v_discount, subtotal_paise),
         total_paise = GREATEST(0, subtotal_paise - LEAST(v_discount, subtotal_paise)) + delivery_fee_paise
   WHERE id = v_order_id
   RETURNING total_paise INTO v_total;

  RETURN v_result || jsonb_build_object('total_paise', v_total, 'discount_paise', LEAST(v_discount, (v_result->>'subtotal_paise')::bigint));
END;
$$;

REVOKE ALL ON FUNCTION public.create_order_v5(
  UUID, public.payment_method, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION,
  DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, JSONB, TEXT, TEXT, UUID, TEXT, TEXT, TEXT, UUID
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_order_v5(
  UUID, public.payment_method, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION,
  DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT, JSONB, TEXT, TEXT, UUID, TEXT, TEXT, TEXT, UUID
) TO authenticated;

NOTIFY pgrst, 'reload schema';
