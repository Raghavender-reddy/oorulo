import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { jsonResponse, requirePost } from '../_shared/cors.ts';

const BARCODE_RE = /^[0-9A-Za-z-]{4,32}$/;
const CATALOG_STAFF_ROLES = new Set([
  'SUPER_ADMIN',
  'ADMIN',
  'OPERATIONS_MANAGER',
  'CATALOG_MANAGER',
  'INVENTORY_MANAGER',
  'WAREHOUSE_MANAGER',
]);

Deno.serve(async (req) => {
  const pre = requirePost(req);
  if (pre) return pre;

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Unauthorized' }, 401, req);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      return jsonResponse({ error: 'Barcode lookup is not configured' }, 503, req);
    }

    const client = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: userData, error: userErr } = await client.auth.getUser();
    if (userErr || !userData.user) {
      return jsonResponse({ error: 'Invalid session' }, 401, req);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: callerRoles, error: roleErr } = await adminClient
      .from('user_roles')
      .select('role:roles(code)')
      .eq('user_id', userData.user.id)
      .eq('is_active', true);

    const isStaff =
      !roleErr &&
      Array.isArray(callerRoles) &&
      callerRoles.some((r) => {
        const roleObj = r.role as { code?: string } | { code?: string }[] | null;
        const code = Array.isArray(roleObj) ? roleObj[0]?.code : roleObj?.code;
        return CATALOG_STAFF_ROLES.has(String(code ?? ''));
      });
    if (!isStaff) {
      return jsonResponse({ error: 'Forbidden: staff role required for barcode lookup' }, 403, req);
    }

    const { barcode } = await req.json();
    const cleanBarcode = String(barcode ?? '').trim();
    if (!BARCODE_RE.test(cleanBarcode)) {
      return jsonResponse({ error: 'Valid barcode (4–32 alphanumeric characters) is required' }, 400, req);
    }

    // 1. Check Oorulo internal product_barcodes first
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
      return jsonResponse(
        {
          source: 'OORULO_INTERNAL',
          found: true,
          requiresReview: false,
          barcode: cleanBarcode,
          internal: internalMatch,
        },
        200,
        req,
      );
    }

    // 2. Query Open Facts catalogs in parallel (fast timeout)
    const openFactsCatalogs = [
      { url: 'https://world.openfoodfacts.org', source: 'OPEN_FOOD_FACTS' },
      { url: 'https://world.openbeautyfacts.org', source: 'OPEN_BEAUTY_FACTS' },
      { url: 'https://world.openproductsfacts.org', source: 'OPEN_PRODUCTS_FACTS' },
    ] as const;

    const settled = await Promise.allSettled(
      openFactsCatalogs.map(async (catalog) => {
        const res = await fetch(
          `${catalog.url}/api/v2/product/${encodeURIComponent(cleanBarcode)}.json`,
          { headers: { 'User-Agent': 'Oorulo-PWA/1.0' }, signal: AbortSignal.timeout(3500) },
        );
        if (!res.ok) return null;
        const json = await res.json();
        if (json.status === 1 && json.product) {
          const p = json.product;
          const name = String(p.product_name || p.generic_name || '').trim();
          if (name) {
            return {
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
            };
          }
        }
        return null;
      }),
    );

    for (const s of settled) {
      if (s.status === 'fulfilled' && s.value) {
        return jsonResponse(s.value, 200, req);
      }
    }

    try {
      const upcRes = await fetch(
        `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(cleanBarcode)}`,
        { headers: { 'User-Agent': 'Oorulo-PWA/1.0' }, signal: AbortSignal.timeout(3500) },
      );
      if (upcRes.ok) {
        const upcJson = await upcRes.json();
        const item = Array.isArray(upcJson.items) ? upcJson.items[0] : null;
        if (item?.title) {
          return jsonResponse(
            {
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
            },
            200,
            req,
          );
        }
      }
    } catch {
      // External lookup is optional; fall through to manual creation
    }

    return jsonResponse(
      {
        source: 'NONE',
        found: false,
        requiresReview: true,
        barcode: cleanBarcode,
        draft: null,
      },
      200,
      req,
    );
  } catch (err) {
    console.error('[barcode-lookup]', err);
    return jsonResponse({ error: 'Barcode lookup failed' }, 500, req);
  }
});
