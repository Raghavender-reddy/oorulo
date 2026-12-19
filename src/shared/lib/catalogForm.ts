import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveProductImageUrl } from '@/shared/lib/productImages';

export const PACK_UNITS = [
  { value: 'g', label: 'g (Grams)' },
  { value: 'kg', label: 'kg (Kilograms)' },
  { value: 'ml', label: 'ml (Milliliters)' },
  { value: 'L', label: 'L (Liters)' },
  { value: 'pack', label: 'pack (Pack / Pouch)' },
  { value: 'pc', label: 'pc (Piece / Unit)' },
  { value: 'dozen', label: 'dozen (12 pcs)' },
  { value: 'box', label: 'box (Box)' },
] as const;

export const BARCODE_FORMATS = ['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'CODE_128', 'QR'] as const;
export type BarcodeFormat = (typeof BARCODE_FORMATS)[number];

const UNIT_ALIASES: Record<string, string> = {
  g: 'g',
  gm: 'g',
  gms: 'g',
  gram: 'g',
  grams: 'g',
  kg: 'kg',
  kgs: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  ml: 'ml',
  l: 'L',
  ltr: 'L',
  ltrs: 'L',
  liter: 'L',
  liters: 'L',
  litre: 'L',
  litres: 'L',
  pack: 'pack',
  packs: 'pack',
  pkt: 'pack',
  pouch: 'pack',
  pc: 'pc',
  pcs: 'pc',
  piece: 'pc',
  pieces: 'pc',
  unit: 'pc',
  units: 'pc',
  dozen: 'dozen',
  doz: 'dozen',
  box: 'box',
  boxes: 'box',
};

export function normalizeUnit(raw?: string | null, fallback = 'pc'): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return fallback;
  return UNIT_ALIASES[trimmed.toLowerCase()] ?? trimmed;
}

export function parsePackageSize(raw: string, fallbackUnit = 'g'): { qty: string; unit: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { qty: '', unit: fallbackUnit };
  const match = trimmed.match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z]+)$/);
  if (match) {
    const mapped = UNIT_ALIASES[(match[2] ?? '').toLowerCase()];
    if (mapped) {
      return { qty: match[1] ?? '', unit: mapped };
    }
  }
  return { qty: trimmed, unit: fallbackUnit };
}

export function formatPackageSize(qty: string, unit: string): string {
  const trimmed = qty.trim();
  if (!trimmed) return `1 ${unit}`;
  if (/[a-zA-Z]/.test(trimmed)) return trimmed;
  return `${trimmed} ${unit}`;
}

export function buildSuggestedSku(params: {
  name: string;
  packSize: string;
  variant?: string;
  barcode?: string;
  existingSkus?: ReadonlySet<string>;
}): string {
  const nameWords = params.name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);
  if (nameWords.length === 0) return '';

  const variantTrimmed = (params.variant ?? '').trim();
  const variantTokens =
    variantTrimmed && variantTrimmed.toLowerCase() !== 'standard'
      ? variantTrimmed
          .toUpperCase()
          .replace(/[^A-Z0-9\s]+/g, ' ')
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 1)
      : [];

  const packToken = params.packSize
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9.]+/g, '')
    .replace(/^\.+|\.+$/g, '');

  const base = [...nameWords, ...variantTokens, ...(packToken ? [packToken] : [])].join('-');
  if (!params.existingSkus || !params.existingSkus.has(base)) {
    return base;
  }

  const barcodeCode = (params.barcode ?? '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
  if (barcodeCode.length >= 4) {
    const withBarcode = `${base}-${barcodeCode.slice(-4)}`;
    if (!params.existingSkus.has(withBarcode)) {
      return withBarcode;
    }
  }

  let seq = 2;
  while (params.existingSkus.has(`${base}-${seq}`)) {
    seq += 1;
  }
  return `${base}-${seq}`;
}

export interface CatalogCategoryOption {
  readonly id: string;
  readonly name: string;
  readonly is_active?: boolean;
}

export interface CatalogBrandOption {
  readonly id: string;
  readonly name: string;
  readonly is_active?: boolean;
}

export interface CatalogProductDraft {
  readonly name: string;
  readonly categoryId: string;
  readonly brandId: string;
  readonly description: string;
  readonly sku: string;
  readonly variantName: string;
  readonly packQty: string;
  readonly packUnit: string;
  readonly mrpInr: string;
  readonly sellingPriceInr: string;
  readonly taxPct: string;
  readonly barcode: string;
  readonly barcodeFormat: BarcodeFormat;
  readonly imageUrl: string | null;
  readonly isActive: boolean;
  readonly minStockThreshold: string;
  readonly targetStockLevel: string;
}

export interface DraftSourceBarcode {
  readonly id?: string;
  readonly barcode?: string | null;
  readonly barcode_format?: string | null;
}

export interface DraftSourceVariant {
  readonly id: string;
  readonly sku: string;
  readonly variant_name?: string | null;
  readonly package_size: string;
  readonly unit_of_measure?: string | null;
  readonly mrp_paise?: number | null;
  readonly selling_price_paise: number;
  readonly tax_bps?: number | null;
  readonly is_active?: boolean | null;
  readonly barcodes?: readonly DraftSourceBarcode[] | null;
}

export interface DraftSourceImage {
  readonly id?: string;
  readonly public_url?: string | null;
  readonly is_primary?: boolean | null;
}

export interface DraftSourceProduct {
  readonly name: string;
  readonly description?: string | null;
  readonly category_id?: string | null;
  readonly brand_id?: string | null;
  readonly is_active?: boolean | null;
  readonly images?: readonly DraftSourceImage[] | null;
}

export function buildDraftFromProduct(params: {
  readonly product?: DraftSourceProduct | null;
  readonly variant?: DraftSourceVariant | null;
  readonly minStockThreshold?: number | null;
  readonly targetStockLevel?: number | null;
}): CatalogProductDraft {
  const { product, variant, minStockThreshold, targetStockLevel } = params;
  const fallbackUnit = normalizeUnit(variant?.unit_of_measure, 'pc');
  const parsedPack = parsePackageSize(variant?.package_size ?? '', fallbackUnit);
  const primaryImage =
    product?.images?.find((img) => img.is_primary) ?? product?.images?.[0] ?? null;
  const firstBarcode = variant?.barcodes?.[0] ?? null;
  const fmtCandidate = firstBarcode?.barcode_format ?? 'EAN_13';
  const barcodeFormat: BarcodeFormat = (BARCODE_FORMATS as readonly string[]).includes(fmtCandidate)
    ? (fmtCandidate as BarcodeFormat)
    : 'EAN_13';

  return {
    name: product?.name ?? '',
    categoryId: product?.category_id ?? '',
    brandId: product?.brand_id ?? '',
    description: product?.description ?? '',
    sku: variant?.sku ?? '',
    variantName: variant?.variant_name ?? 'Standard',
    packQty: parsedPack.qty,
    packUnit: parsedPack.unit,
    mrpInr: String((variant?.mrp_paise ?? variant?.selling_price_paise ?? 0) / 100),
    sellingPriceInr: String((variant?.selling_price_paise ?? 0) / 100),
    taxPct: String((variant?.tax_bps ?? 0) / 100),
    barcode: firstBarcode?.barcode ?? '',
    barcodeFormat,
    imageUrl: primaryImage?.public_url ?? null,
    isActive: (product?.is_active ?? true) && (variant?.is_active ?? true),
    minStockThreshold: String(minStockThreshold ?? 5),
    targetStockLevel: String(targetStockLevel ?? 0),
  };
}

export interface GoLiveCatalogProductParams {
  readonly client: SupabaseClient;
  readonly productId: string;
  readonly variantId?: string | null;
  readonly name: string;
  readonly description?: string | null;
  readonly categoryId?: string | null;
  readonly categoryName?: string | null;
  readonly sellingPricePaise: number;
  readonly mrpPaise: number;
  readonly packageSize?: string | null;
  readonly unitOfMeasure?: string | null;
  readonly legacyListingId?: string | null;
  readonly imageUrl?: string | null;
  readonly townId?: string | null;
  readonly hubId?: string | null;
  readonly availableQty?: number | null;
}

export type GoLiveResult =
  | { readonly ok: true; readonly available: boolean; readonly message: string }
  | { readonly ok: false; readonly error: string };

async function resolveHubIdForTown(
  client: SupabaseClient,
  townId?: string | null,
  explicitHubId?: string | null,
): Promise<string | null> {
  if (explicitHubId) return explicitHubId;
  if (!townId) return null;
  const { data } = await client
    .from('shops')
    .select('id')
    .eq('town_id', townId)
    .eq('is_hub', true)
    .is('deleted_at', null)
    .limit(1);
  const first = Array.isArray(data) ? (data[0] as { id?: string } | undefined) : null;
  return first?.id ?? null;
}

export async function syncStorefrontListingRecord(params: {
  readonly client: SupabaseClient;
  readonly productId: string;
  readonly variantId?: string | null;
  readonly title: string;
  readonly description?: string | null;
  readonly categoryLabel: string;
  readonly pricePaise: number;
  readonly mrpPaise: number;
  readonly unitLabel: string;
  readonly imageUrl: string | null;
  readonly isAvailable: boolean;
  readonly stockQty?: number | null;
  readonly legacyListingId?: string | null;
  readonly townId?: string | null;
  readonly hubId?: string | null;
}): Promise<{ readonly listingId: string | null; readonly error: string | null }> {
  const {
    client,
    productId,
    variantId,
    title,
    description,
    categoryLabel,
    pricePaise,
    mrpPaise,
    unitLabel,
    imageUrl,
    isAvailable,
    stockQty,
    legacyListingId,
    townId,
    hubId,
  } = params;

  const effectiveMrpPaise = mrpPaise > 0 ? mrpPaise : pricePaise;
  const resolvedHubId = await resolveHubIdForTown(client, townId, hubId);

  let syncedListingId: string | null = legacyListingId ?? null;
  let syncErrMsg: string | null = null;

  if (variantId) {
    const { data, error } = await client.rpc('sync_variant_to_storefront_listing', {
      p_product_id: productId,
      p_variant_id: variantId,
      p_town_id: townId ?? null,
      p_category: categoryLabel,
      p_price_paise: pricePaise,
      p_mrp_paise: effectiveMrpPaise,
      p_image_url: imageUrl,
    });
    if (error) {
      syncErrMsg = error.message;
    } else if (typeof data === 'string' && data.length > 0) {
      syncedListingId = data;
    }
  }

  if (syncedListingId) {
    const updatePayload: Record<string, unknown> = {
      title,
      description: description?.trim() || null,
      category: categoryLabel,
      price_paise: pricePaise,
      mrp_paise: effectiveMrpPaise,
      unit_label: unitLabel,
      image_url: imageUrl,
      is_available: isAvailable,
    };
    if (resolvedHubId) {
      updatePayload.shop_id = resolvedHubId;
    }
    if (townId) {
      updatePayload.town_id = townId;
    }
    if (stockQty !== null && stockQty !== undefined) {
      updatePayload.stock_qty = stockQty;
    }
    const { error: updateErr } = await client
      .from('listings')
      .update(updatePayload)
      .eq('id', syncedListingId);
    if (updateErr) {
      return { listingId: syncedListingId, error: updateErr.message };
    }
    return { listingId: syncedListingId, error: null };
  }

  if (resolvedHubId && townId) {
    const { data: inserted, error: insertErr } = await client
      .from('listings')
      .insert({
        shop_id: resolvedHubId,
        town_id: townId,
        listing_type: 'PRODUCT',
        title,
        description: description?.trim() || null,
        category: categoryLabel,
        price_paise: pricePaise,
        mrp_paise: effectiveMrpPaise,
        unit_label: unitLabel,
        stock_qty: stockQty ?? 0,
        image_url: imageUrl,
        is_available: isAvailable,
      })
      .select('id')
      .single();
    const insertedId = (inserted as { id?: string } | null)?.id ?? null;
    if (!insertErr && insertedId) {
      await client
        .from('products')
        .update({ legacy_listing_id: insertedId })
        .eq('id', productId);
      return { listingId: insertedId, error: null };
    }
    if (insertErr) {
      return { listingId: null, error: insertErr.message };
    }
  }

  return { listingId: null, error: syncErrMsg };
}

/**
 * Ensures all publish prerequisites (active variant, pack unit, MRP >= price,
 * optional fallback product image row for legacy DB triggers, and storefront
 * listing sync onto the operating hub) are satisfied before bringing a product live.
 */
export async function goLiveCatalogProduct(
  params: GoLiveCatalogProductParams,
): Promise<GoLiveResult> {
  const {
    client,
    productId,
    variantId,
    name,
    description,
    categoryId,
    categoryName,
    sellingPricePaise,
    mrpPaise,
    packageSize,
    unitOfMeasure,
    legacyListingId,
    imageUrl,
    townId,
    hubId,
    availableQty,
  } = params;

  if (!categoryId) {
    return {
      ok: false,
      error: 'Product cannot go live: pick a Category in Edit first.',
    };
  }
  if (!Number.isFinite(sellingPricePaise) || sellingPricePaise <= 0) {
    return {
      ok: false,
      error: 'Product cannot go live: Selling Price must be greater than ₹0.',
    };
  }
  if (mrpPaise > 0 && sellingPricePaise > mrpPaise) {
    return {
      ok: false,
      error: 'Product cannot go live: Selling Price cannot exceed MRP.',
    };
  }

  const effectiveMrpPaise = mrpPaise > 0 ? mrpPaise : sellingPricePaise;
  const safePackSize = packageSize?.trim() || '1 pc';
  const safeUnit = normalizeUnit(unitOfMeasure, parsePackageSize(safePackSize, 'pc').unit);

  if (variantId) {
    const { error: varErr } = await client
      .from('product_variants')
      .update({
        is_active: true,
        package_size: safePackSize,
        unit_of_measure: safeUnit,
        mrp_paise: effectiveMrpPaise,
      })
      .eq('id', variantId);
    if (varErr) {
      return { ok: false, error: varErr.message };
    }
  } else {
    await client.from('product_variants').update({ is_active: true }).eq('product_id', productId);
  }

  let resolvedImageUrl = imageUrl?.trim() || null;
  if (!resolvedImageUrl) {
    const { data: existingImages } = await client
      .from('product_images')
      .select('id, public_url')
      .eq('product_id', productId)
      .limit(1);
    const firstExisting = (existingImages as Array<{ public_url?: string | null }> | null)?.[0];
    if (firstExisting?.public_url?.trim()) {
      resolvedImageUrl = firstExisting.public_url.trim();
    } else {
      // Satisfies legacy DB trigger trg_product_publish_gate / publish_product
      // even when the staff member kept Product Photo optional.
      const fallbackUrl = resolveProductImageUrl(name, categoryName || 'General', null);
      await client.from('product_images').insert({
        product_id: productId,
        variant_id: variantId ?? null,
        public_url: fallbackUrl,
        is_primary: true,
      });
      resolvedImageUrl = fallbackUrl;
    }
  }

  const { error: rpcErr } = await client.rpc('publish_product', {
    p_product_id: productId,
  });

  if (rpcErr) {
    // Fallback when INVENTORY_MANAGER / town admin hits pre-022 SECURITY DEFINER check
    // while RLS on public.products allows direct activation.
    const { error: directErr } = await client
      .from('products')
      .update({ is_active: true })
      .eq('id', productId);
    if (directErr) {
      return { ok: false, error: directErr.message || rpcErr.message };
    }
  }

  const hasStock = availableQty === null || availableQty === undefined || availableQty > 0;
  const resolvedCatLabel = categoryName?.trim() || 'General';
  const syncRes = await syncStorefrontListingRecord({
    client,
    productId,
    variantId,
    title: name,
    description,
    categoryLabel: resolvedCatLabel,
    pricePaise: sellingPricePaise,
    mrpPaise: effectiveMrpPaise,
    unitLabel: safePackSize,
    imageUrl: resolvedImageUrl,
    isAvailable: hasStock,
    stockQty: availableQty,
    legacyListingId,
    townId,
    hubId,
  });

  if (syncRes.error) {
    return {
      ok: false,
      error: `Published in catalog, but storefront sync failed: ${syncRes.error}`,
    };
  }

  if (!hasStock) {
    return {
      ok: true,
      available: false,
      message:
        'Product published, but Available Stock is 0 — add stock (+10 Inward) so customers can buy it.',
    };
  }

  return {
    ok: true,
    available: true,
    message: 'Product is now Live on catalog & storefront.',
  };
}

export interface SaveCatalogProductEditParams {
  readonly client: SupabaseClient;
  readonly productId: string;
  readonly variantId?: string | null;
  readonly inventoryId?: string | null;
  readonly legacyListingId?: string | null;
  readonly existingImageId?: string | null;
  readonly existingBarcodeId?: string | null;
  readonly previousMinThreshold?: number;
  readonly previousTargetLevel?: number;
  readonly townId?: string | null;
  readonly hubId?: string | null;
  readonly availableQty?: number | null;
  readonly draft: CatalogProductDraft;
  readonly categories: readonly CatalogCategoryOption[];
  readonly syncBrand?: boolean;
  readonly syncStockTargets?: boolean;
}

export type SaveEditResult =
  | { readonly ok: true; readonly message: string }
  | { readonly ok: false; readonly error: string };

export async function saveCatalogProductEdit(
  params: SaveCatalogProductEditParams,
): Promise<SaveEditResult> {
  const {
    client,
    productId,
    variantId,
    inventoryId,
    legacyListingId,
    existingImageId,
    existingBarcodeId,
    previousMinThreshold,
    previousTargetLevel,
    townId,
    hubId,
    availableQty,
    draft,
    categories,
    syncBrand = false,
    syncStockTargets = false,
  } = params;

  const trimmedName = draft.name.trim();
  if (!trimmedName) {
    return { ok: false, error: 'Product name is required.' };
  }

  const trimmedSku = draft.sku.trim().toUpperCase();
  if (variantId && !trimmedSku) {
    return { ok: false, error: 'SKU is required.' };
  }

  const sellingPaise = Math.max(0, Math.round(Number(draft.sellingPriceInr) * 100));
  const mrpPaise = Math.max(0, Math.round(Number(draft.mrpInr) * 100));
  if (!Number.isFinite(sellingPaise) || !Number.isFinite(mrpPaise)) {
    return { ok: false, error: 'Enter valid MRP and Selling Price numbers.' };
  }
  if (mrpPaise > 0 && sellingPaise > mrpPaise) {
    return { ok: false, error: 'Selling Price cannot be above MRP.' };
  }

  if (draft.isActive && !draft.categoryId) {
    return { ok: false, error: 'Select a Category before taking the product live.' };
  }
  if (draft.isActive && sellingPaise <= 0) {
    return { ok: false, error: 'Set Selling Price above ₹0 before taking the product live.' };
  }

  const formattedPackSize = formatPackageSize(draft.packQty, draft.packUnit);
  const taxPctNum = Number(draft.taxPct);
  const taxBps = Number.isFinite(taxPctNum)
    ? Math.max(0, Math.min(2800, Math.round(taxPctNum * 100)))
    : 0;
  const effectiveMrpPaise =
    draft.isActive && mrpPaise <= 0 && sellingPaise > 0 ? sellingPaise : mrpPaise;
  const cleanedImageUrl = draft.imageUrl?.trim() || null;

  if (variantId) {
    const { error: varErr } = await client
      .from('product_variants')
      .update({
        sku: trimmedSku,
        variant_name: draft.variantName.trim() || 'Standard',
        package_size: formattedPackSize,
        unit_of_measure: draft.packUnit || 'pc',
        mrp_paise: effectiveMrpPaise,
        selling_price_paise: sellingPaise,
        tax_bps: taxBps,
        is_active: draft.isActive,
      })
      .eq('id', variantId);
    if (varErr) {
      return { ok: false, error: varErr.message };
    }
  }

  if (cleanedImageUrl) {
    if (existingImageId) {
      await client
        .from('product_images')
        .update({
          public_url: cleanedImageUrl,
          variant_id: variantId ?? null,
          is_primary: true,
        })
        .eq('id', existingImageId);
    } else {
      await client.from('product_images').insert({
        product_id: productId,
        variant_id: variantId ?? null,
        public_url: cleanedImageUrl,
        is_primary: true,
      });
    }
  } else if (existingImageId) {
    await client.from('product_images').delete().eq('id', existingImageId);
  }

  if (variantId) {
    const trimmedBarcode = draft.barcode.trim();
    if (trimmedBarcode) {
      if (existingBarcodeId) {
        await client
          .from('product_barcodes')
          .update({
            barcode: trimmedBarcode,
            barcode_format: draft.barcodeFormat,
          })
          .eq('id', existingBarcodeId);
      } else {
        await client.from('product_barcodes').insert({
          variant_id: variantId,
          barcode: trimmedBarcode,
          barcode_format: draft.barcodeFormat,
          is_primary: true,
        });
      }
    } else if (existingBarcodeId) {
      await client.from('product_barcodes').delete().eq('id', existingBarcodeId);
    }
  }

  const productUpdate: Record<string, unknown> = {
    name: trimmedName,
    description: draft.description.trim() || null,
    category_id: draft.categoryId || null,
  };
  if (syncBrand) {
    productUpdate.brand_id = draft.brandId || null;
  }
  if (!draft.isActive) {
    productUpdate.is_active = false;
  }

  const { error: prodErr } = await client
    .from('products')
    .update(productUpdate)
    .eq('id', productId);
  if (prodErr) {
    return { ok: false, error: prodErr.message };
  }

  if (syncStockTargets && inventoryId) {
    const nextMin = Math.max(0, Number.parseInt(draft.minStockThreshold, 10) || 0);
    const parsedTarget = Number.parseInt(draft.targetStockLevel, 10);
    const nextTarget = Math.max(nextMin, Number.isFinite(parsedTarget) ? parsedTarget : nextMin);
    if (nextMin !== (previousMinThreshold ?? 0) || nextTarget !== (previousTargetLevel ?? 0)) {
      const { error: targetErr } = await client.rpc('set_inventory_targets', {
        p_inventory_id: inventoryId,
        p_min_stock_threshold: nextMin,
        p_target_stock_level: nextTarget,
      });
      if (targetErr) {
        await client
          .from('inventory')
          .update({ min_stock_threshold: nextMin, target_stock_level: nextTarget })
          .eq('id', inventoryId);
      }
    }
  }

  const categoryName = categories.find((c) => c.id === draft.categoryId)?.name ?? null;
  let liveNotice = 'Product details updated.';

  if (draft.isActive) {
    const liveRes = await goLiveCatalogProduct({
      client,
      productId,
      variantId,
      name: trimmedName,
      description: draft.description.trim() || null,
      categoryId: draft.categoryId || null,
      categoryName,
      sellingPricePaise: sellingPaise,
      mrpPaise: effectiveMrpPaise,
      packageSize: formattedPackSize,
      unitOfMeasure: draft.packUnit || 'pc',
      legacyListingId,
      imageUrl: cleanedImageUrl,
      townId,
      hubId,
      availableQty,
    });
    if (!liveRes.ok) {
      return { ok: false, error: liveRes.error };
    }
    liveNotice = liveRes.message;
  } else if (legacyListingId) {
    await client
      .from('listings')
      .update({
        title: trimmedName,
        description: draft.description.trim() || null,
        price_paise: sellingPaise,
        mrp_paise: effectiveMrpPaise > 0 ? effectiveMrpPaise : sellingPaise,
        unit_label: formattedPackSize,
        image_url: cleanedImageUrl,
        is_available: false,
        ...(categoryName ? { category: categoryName } : {}),
      })
      .eq('id', legacyListingId);
  }

  return {
    ok: true,
    message: draft.isActive ? `Saved. ${liveNotice}` : 'Product saved as Draft / Disabled.',
  };
}
