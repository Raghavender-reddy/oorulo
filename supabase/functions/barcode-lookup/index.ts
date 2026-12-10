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

    // 2. Optional Open Food Facts fallback for draft pre-fill
    try {
      const offRes = await fetch(
        `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(cleanBarcode)}.json`,
        { headers: { 'User-Agent': 'OoruLo-PWA/1.0' } },
      );
      if (offRes.ok) {
        const offJson = await offRes.json();
        if (offJson.status === 1 && offJson.product) {
          const p = offJson.product;
          return jsonResponse({
            source: 'OPEN_FOOD_FACTS',
            found: true,
            requiresReview: true,
            barcode: cleanBarcode,
            draft: {
              name: p.product_name || p.generic_name || '',
              brandName: p.brands || '',
              packageSize: p.quantity || '',
              description: p.ingredients_text || '',
              imageUrl: p.image_front_url || null,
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
