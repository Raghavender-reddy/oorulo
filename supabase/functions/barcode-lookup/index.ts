import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const client = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: userData, error: userErr } = await client.auth.getUser();
    if (userErr || !userData.user) {
      return jsonResponse({ error: 'Invalid session' }, 401);
    }

    const { barcode } = await req.json();
    const cleanBarcode = String(barcode ?? '').trim();
    if (!cleanBarcode || cleanBarcode.length < 4) {
      return jsonResponse({ error: 'Valid barcode is required' }, 400);
    }

    // 1. Check OoruLo internal product_barcodes first
    const { data: internalMatch } = await client
      .from('product_barcodes')
      .select(`
        id,
        barcode,
        barcode_format,
        variant:product_variants (
          id,
          sku,
          variant_name,
          unit_of_measure,
          package_size,
          mrp_paise,
          selling_price_paise,
          product:products (
            id,
            name,
            description,
            category_id,
            brand_id
          )
        )
      `)
      .eq('barcode', cleanBarcode)
      .maybeSingle();

    if (internalMatch?.variant) {
      return jsonResponse({
        source: 'OORULO_INTERNAL',
        found: true,
        requiresReview: false,
        barcode: cleanBarcode,
        internal: internalMatch,
      });
    }

    // 2. Query Open Food Facts, Open Beauty Facts, Open Products Facts, and UPCItemDB
    const openFactsCatalogs = [
      { url: 'https://world.openfoodfacts.org', source: 'OPEN_FOOD_FACTS' },
      { url: 'https://world.openbeautyfacts.org', source: 'OPEN_BEAUTY_FACTS' },
      { url: 'https://world.openproductsfacts.org', source: 'OPEN_PRODUCTS_FACTS' },
    ] as const;

    for (const catalog of openFactsCatalogs) {
      try {
        const res = await fetch(
          `${catalog.url}/api/v2/product/${encodeURIComponent(cleanBarcode)}.json`,
          { headers: { 'User-Agent': 'Oorulo-PWA/1.0' }, signal: AbortSignal.timeout(5000) },
        );
        if (res.ok) {
          const json = await res.json();
          if (json.status === 1 && json.product) {
            const p = json.product;
            const name = String(p.product_name || p.generic_name || '').trim();
            if (name) {
              return jsonResponse({
                source: catalog.source,
                found: true,
                requiresReview: true,
                barcode: cleanBarcode,
                draft: {
                  barcode: cleanBarcode,
                  name,
                  brandName: p.brands || '',
                  packageSize: p.quantity || '',
                  description: p.ingredients_text || p.categories || '',
                  imageUrl: p.image_front_url || p.image_url || null,
                },
              });
            }
          }
        }
      } catch {
        // Try next catalog
      }
    }

    try {
      const upcRes = await fetch(
        `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(cleanBarcode)}`,
        { headers: { 'User-Agent': 'Oorulo-PWA/1.0' }, signal: AbortSignal.timeout(5000) },
      );
      if (upcRes.ok) {
        const upcJson = await upcRes.json();
        const item = Array.isArray(upcJson.items) ? upcJson.items[0] : null;
        if (item?.title) {
          return jsonResponse({
            source: 'UPC_ITEM_DB',
            found: true,
            requiresReview: true,
            barcode: cleanBarcode,
            draft: {
              barcode: cleanBarcode,
              name: String(item.title),
              brandName: String(item.brand ?? ''),
              packageSize: String(item.size ?? item.weight ?? ''),
              description: String(item.description ?? item.category ?? ''),
              imageUrl: Array.isArray(item.images) && item.images[0] ? String(item.images[0]) : null,
            },
          });
        }
      }
    } catch {
      // External lookup is optional; fall through to manual creation
    }

    return jsonResponse({
      source: 'NONE',
      found: false,
      requiresReview: true,
      barcode: cleanBarcode,
      draft: null,
    });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : 'Barcode lookup error' }, 500);
  }
});
