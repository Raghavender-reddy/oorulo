import type { SupabaseClient } from '@supabase/supabase-js';

export interface ExternalProductDraft {
  readonly barcode?: string;
  readonly name: string;
  readonly brandName: string;
  readonly packageSize: string;
  readonly description: string;
  readonly imageUrl: string | null;
  readonly source: 'OPEN_FOOD_FACTS' | 'OPEN_BEAUTY_FACTS' | 'OPEN_PRODUCTS_FACTS' | 'UPC_ITEM_DB';
}

export interface InternalVariantMatch {
  readonly id: string;
  readonly sku: string;
  readonly variant_name: string;
  readonly package_size: string;
  readonly mrp_paise: number;
  readonly selling_price_paise: number;
  readonly product: { readonly id?: string; readonly name: string } | null;
}

export interface BarcodeLookupOutcome {
  readonly source:
    | 'MANA_OORI_INTERNAL'
    | 'OPEN_FOOD_FACTS'
    | 'OPEN_BEAUTY_FACTS'
    | 'OPEN_PRODUCTS_FACTS'
    | 'UPC_ITEM_DB'
    | 'NONE';
  readonly found: boolean;
  readonly requiresReview: boolean;
  readonly barcode: string;
  readonly internalVariant?: InternalVariantMatch;
  readonly draft?: ExternalProductDraft;
}

async function fetchOpenFactsProduct(
  baseUrl: string,
  source: ExternalProductDraft['source'],
  barcode: string,
): Promise<ExternalProductDraft | null> {
  try {
    const res = await fetch(`${baseUrl}/api/v2/product/${encodeURIComponent(barcode)}.json`, {
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      status?: number;
      product?: {
        product_name?: string;
        generic_name?: string;
        brands?: string;
        quantity?: string;
        ingredients_text?: string;
        categories?: string;
        image_front_url?: string;
        image_url?: string;
      };
    };
    if (json.status !== 1 || !json.product) return null;
    const p = json.product;
    const name = (p.product_name || p.generic_name || '').trim();
    if (!name) return null;
    return {
      barcode,
      name,
      brandName: (p.brands || '').trim(),
      packageSize: (p.quantity || '1 unit').trim(),
      description: (p.ingredients_text || p.categories || '').trim(),
      imageUrl: p.image_front_url || p.image_url || null,
      source,
    };
  } catch {
    return null;
  }
}

export async function lookupBarcodeAcrossSources(
  client: SupabaseClient,
  rawBarcode: string,
): Promise<BarcodeLookupOutcome> {
  const cleanBarcode = rawBarcode.trim();
  if (!cleanBarcode) {
    return { source: 'NONE', found: false, requiresReview: true, barcode: '' };
  }

  // 1. Check Mana Oori internal product_barcodes directly first
  try {
    const { data: internalMatch } = await client
      .from('product_barcodes')
      .select(
        'id, barcode, variant:product_variants(id, sku, variant_name, package_size, mrp_paise, selling_price_paise, product:products(id, name))',
      )
      .eq('barcode', cleanBarcode)
      .maybeSingle();

    const variant = (internalMatch as { variant?: InternalVariantMatch | InternalVariantMatch[] | null } | null)?.variant;
    const resolvedVariant = Array.isArray(variant) ? variant[0] : variant;
    if (resolvedVariant) {
      return {
        source: 'MANA_OORI_INTERNAL',
        found: true,
        requiresReview: false,
        barcode: cleanBarcode,
        internalVariant: resolvedVariant,
      };
    }
  } catch {
    // Continue to external sources if query fails offline
  }

  // 2. Direct parallel CORS lookup across Open Food Facts, Open Beauty Facts & Open Products Facts
  const results = await Promise.allSettled([
    fetchOpenFactsProduct('https://world.openfoodfacts.org', 'OPEN_FOOD_FACTS', cleanBarcode),
    fetchOpenFactsProduct('https://world.openbeautyfacts.org', 'OPEN_BEAUTY_FACTS', cleanBarcode),
    fetchOpenFactsProduct('https://world.openproductsfacts.org', 'OPEN_PRODUCTS_FACTS', cleanBarcode),
  ]);

  for (const r of results) {
    if (r.status === 'fulfilled' && r.value) {
      return {
        source: r.value.source,
        found: true,
        requiresReview: true,
        barcode: cleanBarcode,
        draft: r.value,
      };
    }
  }

  // 3. Optional Supabase Edge Function fallback (if deployed, handles server-side UPCitemdb)
  try {
    const { data: edgeData, error: edgeErr } = await client.functions.invoke('barcode-lookup', {
      body: { barcode: cleanBarcode },
    });
    if (!edgeErr && edgeData?.found && edgeData?.draft) {
      return {
        source: (edgeData.source as BarcodeLookupOutcome['source']) ?? 'UPC_ITEM_DB',
        found: true,
        requiresReview: true,
        barcode: cleanBarcode,
        draft: edgeData.draft as ExternalProductDraft,
      };
    }
  } catch {
    // Edge Function optional; fall through cleanly
  }

  return { source: 'NONE', found: false, requiresReview: true, barcode: cleanBarcode };
}

export async function searchWebProducts(query: string): Promise<ExternalProductDraft[]> {
  const clean = query.trim();
  if (!clean) return [];

  // If user pasted a numeric barcode into web search, try barcode lookup across Open*Facts too
  if (/^\d{6,14}$/.test(clean)) {
    const byCode = await Promise.allSettled([
      fetchOpenFactsProduct('https://world.openfoodfacts.org', 'OPEN_FOOD_FACTS', clean),
      fetchOpenFactsProduct('https://world.openbeautyfacts.org', 'OPEN_BEAUTY_FACTS', clean),
      fetchOpenFactsProduct('https://world.openproductsfacts.org', 'OPEN_PRODUCTS_FACTS', clean),
    ]);
    const hits = byCode
      .filter((r): r is PromiseFulfilledResult<ExternalProductDraft | null> => r.status === 'fulfilled')
      .map((r) => r.value)
      .filter((v): v is ExternalProductDraft => v !== null);
    if (hits.length > 0) return hits;
  }

  try {
    const url = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(clean)}&page_size=6`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return [];

    const json = (await res.json()) as {
      hits?: Array<{
        code?: string;
        product_name?: string;
        generic_name?: string;
        brands?: string | string[];
        quantity?: string;
        categories_tags?: string[];
        image_front_small_url?: string;
        image_front_url?: string;
        image_url?: string;
      }>;
    };

    const list: ExternalProductDraft[] = [];
    for (const h of json.hits ?? []) {
      const name = (h.product_name || h.generic_name || '').trim();
      if (!name) continue;
      const rawBrands = Array.isArray(h.brands) ? h.brands : (h.brands ?? '').split(',');
      const brandStr = rawBrands
        .map((b) => b.trim().replace(/^[a-z]{2}:/i, ''))
        .filter(Boolean)
        .join(', ');
      list.push({
        barcode: h.code || undefined,
        name,
        brandName: brandStr,
        packageSize: (h.quantity || '1 unit').trim(),
        description: '',
        imageUrl: h.image_front_small_url || h.image_front_url || h.image_url || null,
        source: 'OPEN_FOOD_FACTS',
      });
    }
    return list;
  } catch {
    return [];
  }
}
