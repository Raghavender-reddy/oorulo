-- Admin-managed pictures on the customer Home screen (Grocery box, Food box, hero banner).
-- Empty = the app's built-in picture is used.

CREATE OR REPLACE FUNCTION public.get_home_visuals()
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb)
    FROM public.platform_settings
   WHERE key IN ('home_grocery_image_url', 'home_food_image_url', 'home_hero_image_url');
$$;
GRANT EXECUTE ON FUNCTION public.get_home_visuals() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.save_home_visuals(p_values JSONB)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_key TEXT;
  v_url TEXT;
BEGIN
  IF NOT public.can_manage_rules() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  FOREACH v_key IN ARRAY ARRAY['home_grocery_image_url', 'home_food_image_url', 'home_hero_image_url'] LOOP
    IF p_values ? v_key THEN
      v_url := NULLIF(btrim(COALESCE(p_values->>v_key, '')), '');
      IF v_url IS NULL THEN
        DELETE FROM public.platform_settings WHERE key = v_key;
      ELSE
        IF v_url !~ '^(https://|/)' THEN
          RAISE EXCEPTION 'Image link must start with https:// or /' USING ERRCODE = 'P0040';
        END IF;
        INSERT INTO public.platform_settings (key, value, description)
        VALUES (v_key, to_jsonb(v_url), 'Home screen picture managed by admin')
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
      END IF;
    END IF;
  END LOOP;
END;
$$;
GRANT EXECUTE ON FUNCTION public.save_home_visuals(JSONB) TO authenticated;
