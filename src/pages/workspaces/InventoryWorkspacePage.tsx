import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Archive,
  Boxes,
  CalendarClock,
  ClipboardList,
  Download,
  Globe,
  History,
  ImagePlus,
  PackagePlus,
  RotateCcw,
  ScanBarcode,
  Search,
  Upload,
} from 'lucide-react';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { checkHasPermission, useAuth } from '@/features/auth';
import { BarcodeScannerModal, type BarcodeScanResult } from '@/features/barcode-scanner/ui/BarcodeScannerModal';
import { useTownContext } from '@/features/town-discovery';
import { removePlainBackground } from '@/shared/lib/removePlainBackground';
import { storageProvider } from '@/shared/config/container';
import {
  lookupBarcodeAcrossSources,
  searchWebProducts,
  type ExternalProductDraft,
} from '@/shared/lib/barcodeLookup';
import {
  PACK_UNITS,
  buildDraftFromProduct,
  buildSuggestedSku,
  formatPackageSize,
  goLiveCatalogProduct,
  parsePackageSize,
  saveCatalogProductEdit,
  syncStorefrontListingRecord,
  type CatalogProductDraft,
} from '@/shared/lib/catalogForm';
import { formatPaiseToInr } from '@/shared/lib/format';
import { AddStockPanel } from './AddStockPanel';
import { stockDelta, type ExistingVariant, type ImportRow, type PlannedRow } from './importPlan';
import { resolveProductImageUrl } from '@/shared/lib/productImages';
import { resolveTownWarehouseId, useOperatingStorefronts } from '@/shared/lib/storefronts';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { CatalogProductEditor } from '@/shared/ui/CatalogProductEditor';
import { FeedbackBanner } from '@/shared/ui/FeedbackBanner';
import {
  BTN_ACTION_GOLD,
  BTN_DANGER,
  BTN_SECONDARY,
  BTN_SUBMIT,
  BTN_WARN,
  toggleStatusButtonClass,
} from '@/shared/ui/buttonStyles';
import { CardListSkeleton, LoadingRegion, Skeleton } from '@/shared/ui/Skeleton';
import { Spinner } from '@/shared/ui/Spinner';
import { WorkspaceHeader, WorkspaceUnauthorized } from '@/shared/ui/WorkspaceHeader';

type InventoryTab = 'stock' | 'add' | 'movements' | 'counts' | 'bulk';

interface InventoryRow {
  readonly id: string;
  readonly variant_id: string;
  readonly physical_qty: number;
  readonly reserved_qty: number;
  readonly damaged_qty: number;
  readonly expired_qty: number;
  readonly available_qty: number;
  readonly min_stock_threshold: number;
  readonly target_stock_level?: number;
  readonly variant: {
    readonly id: string;
    readonly sku: string;
    readonly variant_name: string;
    readonly package_size: string;
    readonly unit_of_measure?: string;
    readonly mrp_paise?: number;
    readonly selling_price_paise: number;
    readonly tax_bps?: number;
    readonly is_active?: boolean;
    readonly barcodes?: ReadonlyArray<{
      readonly id?: string;
      readonly barcode?: string | null;
      readonly barcode_format?: string | null;
    }> | null;
    readonly product: {
      readonly id?: string;
      readonly name: string;
      readonly description?: string | null;
      readonly category_id?: string | null;
      readonly brand_id?: string | null;
      readonly is_active?: boolean;
      readonly legacy_listing_id?: string | null;
      readonly images?: ReadonlyArray<{
        readonly id?: string;
        readonly public_url?: string | null;
        readonly is_primary?: boolean | null;
      }> | null;
    } | null;
  } | null;
}

interface MovementRow {
  readonly id: string;
  readonly movement_type: string;
  readonly qty_delta: number;
  readonly previous_qty: number;
  readonly new_qty: number;
  readonly reason: string;
  readonly created_at: string;
}

interface StockCountRow {
  readonly id: string;
  readonly status: 'DRAFT' | 'POSTED' | 'CANCELLED';
  readonly notes: string | null;
  readonly created_at: string;
  readonly posted_at: string | null;
}

interface StockCountItemRow {
  readonly id: string;
  readonly count_id: string;
  readonly variant_id: string;
  readonly recorded_qty: number;
  readonly counted_qty: number | null;
  readonly variance_qty: number;
  readonly variant: {
    readonly sku: string;
    readonly variant_name: string;
    readonly product: { readonly name: string } | null;
  } | null;
}

export function InventoryWorkspacePage() {
  const { user, capabilities } = useAuth();
  const { activeTown } = useTownContext();
  const { storefronts, currentStorefront } = useOperatingStorefronts();
  const client = getSupabaseClient();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<InventoryTab>('stock');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'oos' | 'expiring'>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [page, setPage] = useState(0);
  const [activeCountId, setActiveCountId] = useState<string | null>(null);

  const canAdjustStock = checkHasPermission(capabilities.permissions, 'INVENTORY_ADJUST');

  // Add Product + Variant form state
  const [barcode, setBarcode] = useState('');
  const [barcodeFormat, setBarcodeFormat] = useState<BarcodeScanResult['format']>('EAN_13');
  const [productName, setProductName] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [targetTownId, setTargetTownId] = useState('');
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<CatalogProductDraft | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [sku, setSku] = useState('');
  const [skuEditedManually, setSkuEditedManually] = useState(false);
  const [variantName, setVariantName] = useState('Standard');
  const [packQty, setPackQty] = useState('500');
  const [packUnit, setPackUnit] = useState('g');
  const [mrpInr, setMrpInr] = useState('100');
  const [priceInr, setPriceInr] = useState('90');
  const [initialQty, setInitialQty] = useState('20');
  const [batchNumber, setBatchNumber] = useState('BATCH-01');
  const [expiryDate, setExpiryDate] = useState('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [webSearchQuery, setWebSearchQuery] = useState('');
  const [webSearching, setWebSearching] = useState(false);
  const [webResults, setWebResults] = useState<ExternalProductDraft[]>([]);
  const [webSearchError, setWebSearchError] = useState<string | null>(null);

  const categoriesQuery = useQuery({
    queryKey: ['inventory-ws', 'categories'],
    enabled: Boolean(user && capabilities.canAccessInventory),
    queryFn: async () => {
      const { data, error } = await client
        .from('categories')
        .select('id, name, slug, is_active')
        .eq('is_active', true)
        .order('sort_order');
      if (error) throw error;
      return (Array.isArray(data) ? data : []) as Array<{ id: string; name: string; slug: string; is_active: boolean }>;
    },
  });

  const brandsQuery = useQuery({
    queryKey: ['inventory-ws', 'brands'],
    enabled: Boolean(user && capabilities.canAccessInventory),
    queryFn: async () => {
      const { data, error } = await client
        .from('brands')
        .select('id, name, is_active')
        .eq('is_active', true)
        .order('name');
      if (error) throw error;
      return (Array.isArray(data) ? data : []) as Array<{ id: string; name: string; is_active: boolean }>;
    },
  });

  const inventoryQuery = useQuery({
    queryKey: ['inventory-ws', 'stock', currentStorefront?.warehouseId ?? null],
    enabled: Boolean(user && capabilities.canAccessInventory),
    queryFn: async () => {
      let query = client
        .from('inventory')
        .select(
          'id, variant_id, physical_qty, reserved_qty, damaged_qty, expired_qty, available_qty, min_stock_threshold, target_stock_level, variant:product_variants(id, sku, variant_name, package_size, unit_of_measure, mrp_paise, selling_price_paise, tax_bps, is_active, barcodes:product_barcodes(id, barcode, barcode_format), product:products(id, name, description, category_id, brand_id, is_active, legacy_listing_id, images:product_images(id, public_url, is_primary)))',
        );
      if (currentStorefront?.warehouseId) {
        query = query.eq('warehouse_id', currentStorefront.warehouseId);
      }
      const { data, error } = await query
        .order('updated_at', { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as unknown as InventoryRow[];
    },
  });

  const expiringQuery = useQuery({
    queryKey: ['inventory-ws', 'expiring'],
    enabled: Boolean(user && capabilities.canAccessInventory),
    queryFn: async () => {
      const inSevenDays = new Date();
      inSevenDays.setDate(inSevenDays.getDate() + 7);
      const { data, error } = await client
        .from('inventory_batches')
        .select('variant_id, batch_number, expiry_date, remaining_qty')
        .gt('remaining_qty', 0)
        .not('expiry_date', 'is', null)
        .lte('expiry_date', inSevenDays.toISOString().slice(0, 10))
        .limit(500);
      if (error) throw error;
      return (Array.isArray(data) ? data : []) as Array<{
        variant_id: string;
        batch_number: string;
        expiry_date: string;
        remaining_qty: number;
      }>;
    },
  });

  const toBuyQuery = useQuery({
    queryKey: ['inventory-ws', 'to-buy', activeTown?.id],
    enabled: Boolean(user && capabilities.canAccessInventory && tab === 'stock'),
    queryFn: async () => {
      const { data, error } = await client.rpc('get_to_buy_list', {
        p_town_id: activeTown?.id ?? null,
      });
      if (error) throw error;
      return (Array.isArray(data) ? data : []) as Array<{
        variant_id: string;
        title: string;
        sku: string;
        available_qty: number;
        target_stock_level: number;
        suggested_qty: number;
      }>;
    },
  });

  const movementsQuery = useQuery({
    queryKey: ['inventory-ws', 'movements', currentStorefront?.warehouseId ?? null],
    enabled: Boolean(user && capabilities.canAccessInventory && tab === 'movements'),
    queryFn: async () => {
      let query = client
        .from('stock_movements')
        .select('id, movement_type, qty_delta, previous_qty, new_qty, reason, created_at');
      if (currentStorefront?.warehouseId) {
        query = query.eq('warehouse_id', currentStorefront.warehouseId);
      }
      const { data, error } = await query
        .order('created_at', { ascending: false })
        .limit(60);
      if (error) throw error;
      return (data ?? []) as MovementRow[];
    },
  });

  const stockCountsQuery = useQuery({
    queryKey: ['inventory-ws', 'counts', currentStorefront?.warehouseId ?? null],
    enabled: Boolean(user && capabilities.canAccessInventory && tab === 'counts'),
    queryFn: async () => {
      let query = client
        .from('stock_counts')
        .select('id, status, notes, created_at, posted_at');
      if (currentStorefront?.warehouseId) {
        query = query.eq('warehouse_id', currentStorefront.warehouseId);
      }
      const { data, error } = await query
        .order('created_at', { ascending: false })
        .limit(15);
      if (error) throw error;
      return (data ?? []) as StockCountRow[];
    },
  });

  const countItemsQuery = useQuery({
    queryKey: ['inventory-ws', 'count-items', activeCountId],
    enabled: Boolean(user && capabilities.canAccessInventory && activeCountId),
    queryFn: async () => {
      const { data, error } = await client
        .from('stock_count_items')
        .select(
          'id, count_id, variant_id, recorded_qty, counted_qty, variance_qty, variant:product_variants(sku, variant_name, product:products(name))',
        )
        .eq('count_id', activeCountId)
        .limit(400);
      if (error) throw error;
      return (data ?? []) as unknown as StockCountItemRow[];
    },
  });

  if (!user || !capabilities.canAccessInventory) {
    return <WorkspaceUnauthorized workspaceName="Mana Oori Inventory Workspace" />;
  }

  const existingSkus = new Set(
    (inventoryQuery.data ?? [])
      .map((r) => r.variant?.sku?.trim().toUpperCase())
      .filter((code): code is string => Boolean(code)),
  );

  const syncAutoSku = (overrides?: {
    name?: string;
    qty?: string;
    unit?: string;
    variant?: string;
    code?: string;
  }) => {
    const nextPack = formatPackageSize(overrides?.qty ?? packQty, overrides?.unit ?? packUnit);
    setSku(
      buildSuggestedSku({
        name: overrides?.name ?? productName,
        packSize: nextPack,
        variant: overrides?.variant ?? variantName,
        barcode: overrides?.code ?? barcode,
        existingSkus,
      }),
    );
  };

  const applyExternalDraft = (draft: ExternalProductDraft, fallbackBarcode?: string) => {
    const resolvedBarcode = (draft.barcode ?? fallbackBarcode ?? '').trim();
    const parsedPack = parsePackageSize(draft.packageSize || '1 unit', 'pc');
    setProductName(draft.name);
    setPackQty(parsedPack.qty);
    setPackUnit(parsedPack.unit);
    if (resolvedBarcode) {
      setBarcode(resolvedBarcode);
    }
    setImageUrl(draft.imageUrl);
    setSkuEditedManually(false);
    syncAutoSku({
      name: draft.name,
      qty: parsedPack.qty,
      unit: parsedPack.unit,
      code: resolvedBarcode,
    });
    const sourceLabel = draft.source.replace(/_/g, ' ');
    setFeedback(
      `Loaded "${draft.name}" from ${sourceLabel}. Review SKU, MRP, Selling Price, and Stock before saving.`,
    );
  };

  const handleWebSearch = async () => {
    const trimmed = webSearchQuery.trim();
    if (trimmed.length < 2) {
      setWebSearchError('Enter a product name, brand, or barcode (at least 2 characters).');
      return;
    }
    setWebSearching(true);
    setWebSearchError(null);
    setWebResults([]);
    try {
      const results = await searchWebProducts(trimmed);
      setWebResults(results);
      if (results.length === 0) {
        setWebSearchError('No matching products found on web catalogs. Enter details manually below.');
      }
    } catch {
      setWebSearchError('Web search failed due to network connectivity. Enter details manually below.');
    } finally {
      setWebSearching(false);
    }
  };

  const handleBarcodeDetected = async (scan: BarcodeScanResult) => {
    setBarcode(scan.code);
    setBarcodeFormat(scan.format);
    setTab('add');
    setWebSearchError(null);
    setWebResults([]);
    setFeedback(`Scanned ${scan.format}: ${scan.code}. Searching Mana Oori & web databases...`);

    const outcome = await lookupBarcodeAcrossSources(client, scan.code);

    if (outcome.found && outcome.source === 'MANA_OORI_INTERNAL' && outcome.internalVariant) {
      const v = outcome.internalVariant;
      const parsedPack = parsePackageSize(v.package_size ?? '', 'pc');
      setProductName(v.product?.name ?? '');
      setSku(v.sku ?? '');
      setSkuEditedManually(Boolean(v.sku));
      setVariantName(v.variant_name ?? 'Standard');
      setPackQty(parsedPack.qty);
      setPackUnit(parsedPack.unit);
      setMrpInr(String((v.mrp_paise ?? 0) / 100));
      setPriceInr(String((v.selling_price_paise ?? 0) / 100));
      setFeedback(`Loaded existing Mana Oori variant (${v.sku}). You can replenish stock below or in Stock & Levels.`);
    } else if (outcome.found && outcome.draft) {
      applyExternalDraft(outcome.draft, scan.code);
    } else {
      setWebSearchQuery(scan.code);
      if (!skuEditedManually) {
        syncAutoSku({ code: scan.code });
      }
      setFeedback(
        `Barcode ${scan.code} not found in Mana Oori or Open Food/Beauty Facts. Use "Search Web & Load" by product name below or enter manually.`,
      );
    }
  };

  const handleImageFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    const res = await storageProvider.uploadCompressedImage(await removePlainBackground(file), 'catalog');
    setUploadingImg(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setImageUrl(res.value.publicUrl);
    setFeedback('Compressed WebP image uploaded.');
  };

  const activeCategories = categoriesQuery.data ?? [];
  const resolvedCategory =
    activeCategories.find((c) => c.id === selectedCategoryId) ?? activeCategories[0] ?? null;
  const resolvedTownId = targetTownId || currentStorefront?.id || activeTown?.id || null;
  const targetStorefront =
    storefronts.find((sf) => sf.id === resolvedTownId) ?? currentStorefront;
  const resolvedHubId = targetStorefront?.hubId ?? currentStorefront?.hubId ?? null;
  const resolvedWarehouseId =
    targetStorefront?.warehouseId ?? currentStorefront?.warehouseId ?? null;

  const getActiveWarehouseId = async (): Promise<string> => {
    const id = resolvedWarehouseId ?? (await resolveTownWarehouseId(client, resolvedTownId));
    if (!id) {
      throw new Error('No warehouse is configured for this town yet.');
    }
    return id;
  };

  const invalidateCatalogCaches = () => {
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'stock'] });
    void queryClient.invalidateQueries({ queryKey: ['listings', 'nearby'] });
    void queryClient.invalidateQueries({ queryKey: ['storefront-listings'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'products'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'listings'] });
  };

  const syncVariantStockToStorefront = async (variantId: string, nextStockQty: number) => {
    const row = (inventoryQuery.data ?? []).find((r) => r.variant_id === variantId);
    const product = row?.variant?.product;
    const variant = row?.variant;
    if (!row || !product?.id || !variant) return;
    const catName =
      activeCategories.find((c) => c.id === product.category_id)?.name ?? 'General';
    const primaryImg =
      product.images?.find((img) => img.is_primary)?.public_url ??
      product.images?.[0]?.public_url ??
      null;
    const isProductLive = (product.is_active ?? true) && (variant.is_active ?? true);
    await syncStorefrontListingRecord({
      client,
      productId: product.id,
      variantId: row.variant_id,
      title: product.name,
      description: product.description,
      categoryLabel: catName,
      pricePaise: variant.selling_price_paise,
      mrpPaise: variant.mrp_paise ?? variant.selling_price_paise,
      unitLabel: variant.package_size,
      imageUrl: primaryImg,
      isAvailable: isProductLive && nextStockQty > 0,
      stockQty: nextStockQty,
      legacyListingId: product.legacy_listing_id,
      townId: resolvedTownId,
      hubId: resolvedHubId,
    });
  };

  const handleAdjust = async (
    variantId: string,
    movementType: 'INWARD' | 'REDUCTION' | 'DAMAGED' | 'EXPIRED',
    delta: number,
    reason: string,
  ) => {
    setFeedback(null);
    let warehouseId: string;
    try {
      warehouseId = await getActiveWarehouseId();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'No warehouse configured for this town.');
      return;
    }
    const { error } = await client.rpc('adjust_stock_atomic', {
      p_warehouse_id: warehouseId,
      p_variant_id: variantId,
      p_movement_type: movementType,
      p_qty_delta: delta,
      p_reason: reason,
    });
    if (error) {
      setFeedback(error.message);
      return;
    }
    const currentRow = (inventoryQuery.data ?? []).find((r) => r.variant_id === variantId);
    if (currentRow) {
      const availChange =
        movementType === 'INWARD'
          ? Math.abs(delta)
          : -Math.abs(delta);
      const nextAvail = Math.max(0, currentRow.available_qty + availChange);
      await syncVariantStockToStorefront(variantId, nextAvail);
    }
    setFeedback(`Stock updated (${movementType}: ${delta}).`);
    invalidateCatalogCaches();
  };

  const mrpNum = Number(mrpInr);
  const sellingNum = Number(priceInr);
  const hasInvalidPrice =
    Number.isFinite(mrpNum) && Number.isFinite(sellingNum) && mrpNum > 0 && sellingNum > mrpNum;
  const discountPct =
    Number.isFinite(mrpNum) &&
    Number.isFinite(sellingNum) &&
    mrpNum > 0 &&
    sellingNum >= 0 &&
    sellingNum <= mrpNum
      ? Math.round(((mrpNum - sellingNum) / mrpNum) * 100)
      : null;

  const formattedPackSize = formatPackageSize(packQty, packUnit);

  const handlePackQtyChange = (next: string) => {
    const parsed = parsePackageSize(next, '');
    if (parsed.unit) {
      setPackQty(parsed.qty);
      setPackUnit(parsed.unit);
      if (!skuEditedManually) {
        syncAutoSku({ qty: parsed.qty, unit: parsed.unit });
      }
      return;
    }
    setPackQty(next);
    if (!skuEditedManually) {
      syncAutoSku({ qty: next });
    }
  };

  const handleCreateProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!productName.trim() || !sku.trim()) return;
    setFeedback(null);

    const mrpPaise = Math.max(0, Math.round(Number(mrpInr) * 100));
    const sellingPaise = Math.max(0, Math.round(Number(priceInr) * 100));
    if (mrpPaise > 0 && sellingPaise > mrpPaise) {
      setFeedback('Selling Price cannot be higher than MRP.');
      return;
    }

    const slug = `${productName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
    const { data: prod, error: prodErr } = await client
      .from('products')
      .insert({
        name: productName.trim(),
        slug,
        category_id: resolvedCategory?.id ?? null,
        created_by: user.id,
        is_active: true,
      })
      .select('id')
      .single();

    if (prodErr || !prod) {
      setFeedback(prodErr?.message ?? 'Could not create product');
      return;
    }

    const { data: variant, error: varErr } = await client
      .from('product_variants')
      .insert({
        product_id: prod.id,
        sku: sku.trim().toUpperCase(),
        variant_name: variantName.trim() || 'Standard',
        package_size: formattedPackSize,
        unit_of_measure: packUnit,
        mrp_paise: mrpPaise,
        selling_price_paise: sellingPaise,
      })
      .select('id')
      .single();

    if (varErr || !variant) {
      setFeedback(varErr?.message ?? 'Could not create variant');
      return;
    }

    if (barcode.trim()) {
      await client.from('product_barcodes').insert({
        variant_id: variant.id,
        barcode: barcode.trim(),
        barcode_format: barcodeFormat,
      });
    }

    if (imageUrl) {
      await client.from('product_images').insert({
        product_id: prod.id,
        variant_id: variant.id,
        public_url: imageUrl,
        is_primary: true,
      });
    }

    const qty = Number.parseInt(initialQty, 10) || 0;
    let stockErrMsg: string | null = null;
    if (qty > 0) {
      let warehouseId: string | null = null;
      try {
        warehouseId = await getActiveWarehouseId();
      } catch (err) {
        stockErrMsg = err instanceof Error ? err.message : 'No warehouse configured for this town.';
      }
      if (warehouseId) {
        const { error: stockErr } = await client.rpc('adjust_stock_atomic', {
          p_warehouse_id: warehouseId,
          p_variant_id: variant.id,
          p_movement_type: 'INWARD',
          p_qty_delta: qty,
          p_reason: 'Initial stock inward',
          p_batch_number: batchNumber.trim() || null,
          p_expiry_date: expiryDate || null,
        });
        if (stockErr) {
          stockErrMsg = stockErr.message;
        }
      }
    }

    // Sync catalog product directly into the operating storefront hub so customers see it right away
    const categoryLabel = resolvedCategory?.name ?? 'General';
    const syncRes = await syncStorefrontListingRecord({
      client,
      productId: prod.id,
      variantId: variant.id,
      title: productName.trim(),
      categoryLabel,
      pricePaise: sellingPaise,
      mrpPaise,
      unitLabel: formattedPackSize,
      imageUrl,
      isAvailable: qty > 0,
      stockQty: qty,
      townId: resolvedTownId,
      hubId: resolvedHubId,
    });
    const finalSyncError = syncRes.error ?? stockErrMsg;

    setProductName('');
    setSku('');
    setSkuEditedManually(false);
    setVariantName('Standard');
    setPackQty('500');
    setPackUnit('g');
    setBarcode('');
    setExpiryDate('');
    setImageUrl(null);
    setWebResults([]);
    setWebSearchQuery('');
    setFeedback(
      finalSyncError
        ? `Saved in inventory, but storefront sync failed: ${finalSyncError}`
        : qty <= 0
          ? 'Product saved in inventory. Add stock (> 0) so customers can see it on the storefront.'
          : 'Product, variant, barcode, initial stock & customer storefront listing saved.',
    );
    setTab('stock');
    invalidateCatalogCaches();
  };

  const startEditingRow = (row: InventoryRow) => {
    setEditingRowId(row.id);
    setEditDraft(
      buildDraftFromProduct({
        product: row.variant?.product,
        variant: row.variant,
        minStockThreshold: row.min_stock_threshold,
        targetStockLevel: row.target_stock_level,
      }),
    );
  };

  /** Creates one product, variant, barcode, opening stock and storefront listing. Returns an error text or null. */
  const createImportedProduct = async (
    row: ImportRow,
    categorySlug?: string | null,
  ): Promise<string | null> => {
    const category =
      (categorySlug ? activeCategories.find((c) => c.slug === categorySlug) : undefined) ?? resolvedCategory;
    const categoryLabel = category?.name ?? 'General';
    const slug = `${row.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Math.random().toString(36).slice(2, 6)}`;
    const { data: prod, error: prodErr } = await client
      .from('products')
      .insert({ name: row.name, slug, category_id: category?.id ?? null, created_by: user.id, is_active: true })
      .select('id')
      .single();
    if (prodErr || !prod) return prodErr?.message ?? 'Could not save the product.';

    const parsedPack = parsePackageSize(row.packageSize, 'pc');
    const sku =
      row.sku ||
      `${row.name.replace(/[^A-Za-z0-9]+/g, '').slice(0, 6).toUpperCase()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const { data: variant, error: varErr } = await client
      .from('product_variants')
      .insert({
        product_id: prod.id,
        sku,
        variant_name: row.variantName,
        package_size: row.packageSize,
        unit_of_measure: parsedPack.unit,
        mrp_paise: row.mrpPaise,
        selling_price_paise: row.sellingPricePaise,
      })
      .select('id')
      .single();
    if (varErr || !variant) {
      await client.from('products').delete().eq('id', prod.id);
      return varErr?.message ?? 'Could not save the size.';
    }
    if (row.barcode) {
      await client
        .from('product_barcodes')
        .insert({ variant_id: variant.id, barcode: row.barcode, barcode_format: 'EAN_13' });
    }
    const qty = row.qty ?? 0;
    if (qty > 0) {
      const warehouseId = await getActiveWarehouseId();
      await client.rpc('adjust_stock_atomic', {
        p_warehouse_id: warehouseId,
        p_variant_id: variant.id,
        p_movement_type: 'INWARD',
        p_qty_delta: qty,
        p_reason: 'File or catalogue import',
      });
    }
    await syncStorefrontListingRecord({
      client,
      productId: prod.id,
      variantId: variant.id,
      title: row.name,
      categoryLabel,
      pricePaise: row.sellingPricePaise,
      mrpPaise: row.mrpPaise,
      unitLabel: row.packageSize,
      imageUrl: null,
      isAvailable: qty > 0,
      stockQty: qty,
      townId: resolvedTownId,
      hubId: resolvedHubId,
    });
    return null;
  };

  /** Matched product: update price, and make the shelf quantity equal the file. Never deletes. */
  const updateImportedProduct = async (planned: Extract<PlannedRow, { kind: 'update' }>): Promise<string | null> => {
    const { row, match } = planned;
    const { error } = await client
      .from('product_variants')
      .update({ mrp_paise: row.mrpPaise, selling_price_paise: row.sellingPricePaise })
      .eq('id', match.variantId);
    if (error) return error.message;
    const delta = stockDelta(row, match);
    if (delta !== 0) {
      const warehouseId = await getActiveWarehouseId();
      const { error: stockErr } = await client.rpc('adjust_stock_atomic', {
        p_warehouse_id: warehouseId,
        p_variant_id: match.variantId,
        p_movement_type: 'ADJUSTMENT',
        p_qty_delta: delta,
        p_reason: 'File or catalogue import',
      });
      if (stockErr) return stockErr.message;
    }
    return null;
  };

  const existingVariants: ExistingVariant[] = (inventoryQuery.data ?? []).map((r) => ({
    variantId: r.variant_id,
    sku: r.variant?.sku ?? '',
    productName: r.variant?.product?.name ?? '',
    packageSize: r.variant?.package_size ?? '',
    barcodes: (r.variant?.barcodes ?? []).map((b) => b.barcode ?? '').filter(Boolean),
    physicalQty: r.physical_qty,
  }));

  const toggleVariantAvailability = async (row: InventoryRow) => {
    const product = row.variant?.product;
    const variant = row.variant;
    const next = !(variant?.is_active ?? true);

    if (next && product?.id) {
      const catName =
        activeCategories.find((c) => c.id === product.category_id)?.name ?? null;
      const primaryImg =
        product.images?.find((img) => img.is_primary)?.public_url ??
        product.images?.[0]?.public_url ??
        null;
      const res = await goLiveCatalogProduct({
        client,
        productId: product.id,
        variantId: row.variant_id,
        name: product.name,
        description: product.description,
        categoryId: product.category_id,
        categoryName: catName,
        sellingPricePaise: variant?.selling_price_paise ?? 0,
        mrpPaise: variant?.mrp_paise ?? variant?.selling_price_paise ?? 0,
        packageSize: variant?.package_size,
        unitOfMeasure: variant?.unit_of_measure,
        legacyListingId: product.legacy_listing_id,
        imageUrl: primaryImg,
        townId: resolvedTownId,
        hubId: resolvedHubId,
        availableQty: row.available_qty,
      });
      if (!res.ok) {
        startEditingRow(row);
        setFeedback(res.error);
        return;
      }
      setFeedback(res.message);
      invalidateCatalogCaches();
      return;
    }

    const { error } = await client
      .from('product_variants')
      .update({ is_active: next })
      .eq('id', row.variant_id);
    if (!error && product?.legacy_listing_id) {
      await client
        .from('listings')
        .update({ is_available: next })
        .eq('id', product.legacy_listing_id);
    }
    setFeedback(
      error ? error.message : `Item ${next ? 'enabled & restored' : 'disabled / marked OOS'}.`,
    );
    invalidateCatalogCaches();
  };

  const saveInventoryItemEdit = async (row: InventoryRow) => {
    const productId = row.variant?.product?.id;
    if (!editDraft || !productId) return;

    setSavingEdit(true);
    const primaryImageId =
      row.variant?.product?.images?.find((img) => img.is_primary)?.id ??
      row.variant?.product?.images?.[0]?.id ??
      null;
    const firstBarcodeId = row.variant?.barcodes?.[0]?.id ?? null;

    const res = await saveCatalogProductEdit({
      client,
      productId,
      variantId: row.variant_id,
      inventoryId: row.id,
      legacyListingId: row.variant?.product?.legacy_listing_id ?? null,
      existingImageId: primaryImageId,
      existingBarcodeId: firstBarcodeId,
      previousMinThreshold: row.min_stock_threshold,
      previousTargetLevel: row.target_stock_level ?? 0,
      townId: resolvedTownId,
      hubId: resolvedHubId,
      availableQty: row.available_qty,
      draft: editDraft,
      categories: activeCategories,
      syncBrand: true,
      syncStockTargets: true,
    });
    setSavingEdit(false);

    if (!res.ok) {
      setFeedback(res.error);
      return;
    }

    setEditingRowId(null);
    setEditDraft(null);
    setFeedback(res.message);
    invalidateCatalogCaches();
  };

  const publishProductRow = async (row: InventoryRow) => {
    const product = row.variant?.product;
    const variant = row.variant;
    if (!product?.id) return;

    const catName =
      activeCategories.find((c) => c.id === product.category_id)?.name ?? null;
    const primaryImg =
      product.images?.find((img) => img.is_primary)?.public_url ??
      product.images?.[0]?.public_url ??
      null;

    const res = await goLiveCatalogProduct({
      client,
      productId: product.id,
      variantId: row.variant_id,
      name: product.name,
      description: product.description,
      categoryId: product.category_id,
      categoryName: catName,
      sellingPricePaise: variant?.selling_price_paise ?? 0,
      mrpPaise: variant?.mrp_paise ?? variant?.selling_price_paise ?? 0,
      packageSize: variant?.package_size,
      unitOfMeasure: variant?.unit_of_measure,
      legacyListingId: product.legacy_listing_id,
      imageUrl: primaryImg,
      townId: resolvedTownId,
      hubId: resolvedHubId,
      availableQty: row.available_qty,
    });

    if (!res.ok) {
      startEditingRow(row);
      setFeedback(res.error);
      return;
    }

    setFeedback(res.message);
    invalidateCatalogCaches();
  };

  const archiveProductRow = async (row: InventoryRow) => {
    const productId = row.variant?.product?.id;
    if (!productId) return;
    const reason = window.prompt('Archive reason (shown in the audit log):', 'Discontinued');
    if (!reason) return;
    const { error: rpcErr } = await client.rpc('archive_product', {
      p_product_id: productId,
      p_reason: reason,
    });
    if (rpcErr) {
      const { error: fallbackErr } = await client
        .from('products')
        .update({ is_active: false })
        .eq('id', productId);
      if (fallbackErr) {
        setFeedback(fallbackErr.message || rpcErr.message);
        return;
      }
      await client.from('product_variants').update({ is_active: false }).eq('product_id', productId);
    }
    if (row.variant?.product?.legacy_listing_id) {
      await client
        .from('listings')
        .update({ is_available: false })
        .eq('id', row.variant.product.legacy_listing_id);
    }
    setFeedback('Product archived and removed from the storefront.');
    invalidateCatalogCaches();
  };

  const restoreProductRow = async (row: InventoryRow) => {
    const productId = row.variant?.product?.id;
    if (!productId) return;
    await client.from('product_variants').update({ is_active: true }).eq('product_id', productId);
    const { error: rpcErr } = await client.rpc('restore_product', { p_product_id: productId });
    if (rpcErr) {
      await publishProductRow(row);
      return;
    }
    if (row.variant?.product?.legacy_listing_id) {
      await client
        .from('listings')
        .update({ is_available: row.available_qty > 0 })
        .eq('id', row.variant.product.legacy_listing_id);
    }
    setFeedback('Product restored.');
    invalidateCatalogCaches();
  };

  const deleteInventoryItem = async (row: InventoryRow) => {
    const prodId = row.variant?.product?.id;
    if (!prodId) return;
    const reason = window.prompt(
      'Permanent delete is only allowed for products with no order history. Reason:',
      'Duplicate entry',
    );
    if (!reason) return;
    const { error } = await client.rpc('delete_product_safe', {
      p_product_id: prodId,
      p_reason: reason,
    });
    setFeedback(
      error
        ? `${error.message} Use Archive instead to keep history.`
        : 'Product permanently deleted.',
    );
    invalidateCatalogCaches();
  };

  const writeOffExpiredStock = async () => {
    let warehouseId: string;
    try {
      warehouseId = await getActiveWarehouseId();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'No warehouse configured for this town.');
      return;
    }
    const { data, error } = await client.rpc('write_off_expired_stock', {
      p_warehouse_id: warehouseId,
    });
    setFeedback(
      error
        ? error.message
        : `Wrote off expired batches for ${Number(data ?? 0)} variant(s).`,
    );
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'stock'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'expiring'] });
  };

  const startStockCount = async () => {
    let warehouseId: string;
    try {
      warehouseId = await getActiveWarehouseId();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'No warehouse configured for this town.');
      return;
    }
    const { data, error } = await client.rpc('start_stock_count', {
      p_warehouse_id: warehouseId,
      p_category_id: null,
    });
    if (error) {
      setFeedback(error.message);
      return;
    }
    const row = (Array.isArray(data) ? data[0] : data) as { id?: string } | null;
    if (row?.id) {
      setActiveCountId(row.id);
    }
    setFeedback('Draft stock count started from the current recorded quantities.');
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'counts'] });
  };

  const saveCountedQty = async (itemId: string, rawValue: string) => {
    const parsed =
      rawValue.trim() === '' ? null : Math.max(0, Math.round(Number(rawValue) || 0));
    const { error } = await client
      .from('stock_count_items')
      .update({ counted_qty: parsed })
      .eq('id', itemId);
    if (error) {
      setFeedback(error.message);
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'count-items'] });
  };

  const postStockCount = async (countId: string) => {
    const notes = window.prompt('Notes for this stock count (optional):', 'Physical count posted');
    if (notes === null) {
      return;
    }
    const { data, error } = await client.rpc('post_stock_count', {
      p_count_id: countId,
      p_notes: notes,
    });
    setFeedback(
      error ? error.message : `Stock count posted. ${Number(data ?? 0)} variance line(s) adjusted.`,
    );
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'counts'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'count-items'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'stock'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'movements'] });
  };

  const receiveStockWithSupplier = async (variantId: string) => {
    const supplier = window.prompt('Supplier name (optional):', '');
    if (supplier === null) {
      return;
    }
    const qtyRaw = window.prompt('Quantity received:', '10');
    if (qtyRaw === null) {
      return;
    }
    const qty = Math.max(1, Math.round(Number(qtyRaw) || 0));
    const costRaw = window.prompt('Purchase cost per unit in ₹ (optional):', '');
    if (costRaw === null) {
      return;
    }
    let warehouseId: string;
    try {
      warehouseId = await getActiveWarehouseId();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'No warehouse configured for this town.');
      return;
    }
    const { error } = await client.rpc('adjust_stock_atomic', {
      p_warehouse_id: warehouseId,
      p_variant_id: variantId,
      p_movement_type: 'INWARD',
      p_qty_delta: qty,
      p_reason: supplier.trim()
        ? `Inward from ${supplier.trim()}`
        : 'Stock received into warehouse',
    });
    if (error) {
      setFeedback(error.message);
      return;
    }
    const costPaise = costRaw.trim() ? Math.max(0, Math.round(Number(costRaw) * 100)) : null;
    if (supplier.trim() || costPaise !== null) {
      const { data } = await client
        .from('stock_movements')
        .select('id')
        .eq('variant_id', variantId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data?.id) {
        await client
          .from('stock_movements')
          .update({
            supplier_name: supplier.trim() || null,
            cost_paise: costPaise,
          })
          .eq('id', data.id);
      }
    }
    const currentRow = (inventoryQuery.data ?? []).find((r) => r.variant_id === variantId);
    if (currentRow) {
      await syncVariantStockToStorefront(variantId, Math.max(0, currentRow.available_qty + qty));
    }
    setFeedback(`Received ${qty} unit(s)${supplier.trim() ? ` from ${supplier.trim()}` : ''}.`);
    invalidateCatalogCaches();
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'movements'] });
  };

  const updateMinThreshold = async (invId: string, currentMin: number) => {
    const nextMin = currentMin + 5;
    const { error } = await client
      .from('inventory')
      .update({ min_stock_threshold: nextMin })
      .eq('id', invId);
    setFeedback(error ? error.message : `Minimum stock threshold updated to ${nextMin}.`);
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'stock'] });
  };

  const updateTargetLevel = async (row: InventoryRow) => {
    const nextTarget = (row.target_stock_level ?? Math.max(row.min_stock_threshold, 10)) + 10;
    const { error } = await client.rpc('set_inventory_targets', {
      p_inventory_id: row.id,
      p_min_stock_threshold: row.min_stock_threshold,
      p_target_stock_level: nextTarget,
    });
    setFeedback(error ? error.message : `Target stock level updated to ${nextTarget}.`);
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'stock'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'to-buy'] });
  };

  const exportInventoryCsv = () => {
    const header = 'SKU,Product,Size,Physical,Reserved,Damaged,Expired,Available\n';
    const body = rows
      .map(
        (r) =>
          `"${r.variant?.sku ?? ''}","${r.variant?.product?.name ?? ''}","${r.variant?.package_size ?? ''}",${r.physical_qty},${r.reserved_qty},${r.damaged_qty},${r.expired_qty},${r.available_qty}`,
      )
      .join('\n');
    const blob = new Blob([header + body], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'mana-oori-inventory-report.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const rows = inventoryQuery.data ?? [];
  const expiringVariantIds = new Set((expiringQuery.data ?? []).map((b) => b.variant_id));
  const filteredRows = rows.filter((r) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesText =
      !q ||
      (r.variant?.sku ?? '').toLowerCase().includes(q) ||
      (r.variant?.product?.name ?? '').toLowerCase().includes(q);
    if (!matchesText) return false;
    if (categoryFilter !== 'all' && r.variant?.product?.category_id !== categoryFilter) {
      return false;
    }
    if (stockFilter === 'low') return r.available_qty > 0 && r.available_qty <= r.min_stock_threshold;
    if (stockFilter === 'oos') return r.available_qty === 0;
    if (stockFilter === 'expiring') return expiringVariantIds.has(r.variant_id);
    return true;
  });
  const pageSize = 50;
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pagedRows = filteredRows.slice(safePage * pageSize, safePage * pageSize + pageSize);
  const totalPhysical = rows.reduce((s, r) => s + r.physical_qty, 0);
  const totalAvailable = rows.reduce((s, r) => s + r.available_qty, 0);
  const totalReserved = rows.reduce((s, r) => s + r.reserved_qty, 0);
  const lowStockCount = rows.filter((r) => r.available_qty > 0 && r.available_qty <= r.min_stock_threshold).length;
  const oosCount = rows.filter((r) => r.available_qty === 0).length;

  return (
    <div className="space-y-4 pb-8">
      <WorkspaceHeader
        title="Mana Oori Inventory Workspace"
        subtitle="Transaction-safe stock, barcode scanning, batches, expiry & R2 catalog images"
        badgeText="Inventory"
      />

      {/* Dashboard KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        <div className="rounded-2xl border border-line bg-white p-3">
          <p className="text-[11px] font-semibold text-muted">Variants</p>
          <p className="text-lg font-extrabold text-ink">{rows.length}</p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-3">
          <p className="text-[11px] font-semibold text-muted">Physical</p>
          <p className="text-lg font-extrabold text-ink">{totalPhysical}</p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-3">
          <p className="text-[11px] font-semibold text-muted">Available</p>
          <p className="text-lg font-extrabold text-brand">{totalAvailable}</p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-3">
          <p className="text-[11px] font-semibold text-muted">Reserved</p>
          <p className="text-lg font-extrabold text-brand">{totalReserved}</p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-3">
          <p className="text-[11px] font-semibold text-muted">Low / OOS</p>
          <p className="text-lg font-extrabold text-gold">
            {lowStockCount} / {oosCount}
          </p>
        </div>
      </div>

      {/* Action Tabs */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setTab('stock')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            tab === 'stock' ? 'bg-cta text-white' : 'border border-line bg-white text-ink'
          }`}
        >
          <Boxes className="h-3.5 w-3.5" />
          Stock
        </button>
        <button
          type="button"
          onClick={() => setTab('add')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            tab === 'add' ? 'bg-cta text-white' : 'border border-line bg-white text-ink'
          }`}
        >
          <PackagePlus className="h-3.5 w-3.5" />
          Add Product
        </button>
        <button
          type="button"
          onClick={() => setScannerOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-ink px-3.5 py-2 text-xs font-bold text-white"
        >
          <ScanBarcode className="h-3.5 w-3.5" />
          Scan Barcode
        </button>
        <button
          type="button"
          onClick={() => setTab('movements')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            tab === 'movements' ? 'bg-cta text-white' : 'border border-line bg-white text-ink'
          }`}
        >
          <History className="h-3.5 w-3.5" />
          Movements
        </button>
        <button
          type="button"
          onClick={() => setTab('bulk')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            tab === 'bulk' ? 'bg-cta text-white' : 'border border-line bg-white text-ink'
          }`}
        >
          <Upload className="h-3.5 w-3.5" />
          Bulk CSV
        </button>
        <button
          type="button"
          onClick={() => setTab('counts')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            tab === 'counts' ? 'bg-cta text-white' : 'border border-line bg-white text-ink'
          }`}
        >
          <ClipboardList className="h-3.5 w-3.5" />
          Stock Counts
        </button>
      </div>

      <FeedbackBanner message={feedback} sticky onDismiss={() => setFeedback(null)} />

      {tab === 'stock' ? (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-white p-3">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-line px-3 py-1.5">
              <Search className="h-3.5 w-3.5 text-muted/60" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search SKU or product name..."
                className="min-w-0 flex-1 text-xs focus:outline-none"
              />
            </div>
            <select
              value={stockFilter}
              onChange={(e) => {
                setStockFilter(e.target.value as 'all' | 'low' | 'oos' | 'expiring');
                setPage(0);
              }}
              className="rounded-xl border border-line px-2.5 py-1.5 text-xs font-semibold"
            >
              <option value="all">All Stock</option>
              <option value="low">Low Stock</option>
              <option value="oos">Out of Stock</option>
              <option value="expiring">Expiring in 7 days</option>
            </select>
            <select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(0);
              }}
              className="rounded-xl border border-line px-2.5 py-1.5 text-xs font-semibold"
            >
              <option value="all">All Categories</option>
              {(categoriesQuery.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void writeOffExpiredStock()}
              className="inline-flex items-center gap-1 rounded-xl border border-error/30 bg-error-bg px-3 py-1.5 text-xs font-bold text-error"
            >
              <CalendarClock className="h-3.5 w-3.5" />
              Write off expired
            </button>
            <button
              type="button"
              onClick={exportInventoryCsv}
              className="inline-flex items-center gap-1 rounded-xl border border-line px-3 py-1.5 text-xs font-bold text-ink"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </div>

          {(toBuyQuery.data ?? []).length > 0 ? (
            <div className="rounded-2xl border border-warn-ink/25 bg-warn-bg/70 p-3">
              <p className="text-xs font-extrabold text-warn-ink">
                To-buy list — {toBuyQuery.data?.length} item(s) at or below the low-stock level
              </p>
              <p className="mt-1 text-[11px] text-warn-ink">
                {(toBuyQuery.data ?? [])
                  .slice(0, 6)
                  .map((item) => `${item.title} (+${item.suggested_qty})`)
                  .join(' • ')}
              </p>
            </div>
          ) : null}

          {(expiringQuery.data ?? []).length > 0 ? (
            <div className="rounded-2xl border border-warn-ink/25 bg-warn-bg/70 p-3">
              <p className="text-xs font-extrabold text-warn-ink">
                {expiringQuery.data?.length} batch(es) expire within 7 days
              </p>
              <p className="mt-1 text-[11px] text-warn-ink">
                {(expiringQuery.data ?? [])
                  .slice(0, 4)
                  .map((b) => `${b.batch_number} · ${b.expiry_date}`)
                  .join(' • ')}
              </p>
            </div>
          ) : null}

          {inventoryQuery.isLoading ? (
            <CardListSkeleton label="Loading inventory…" count={4} rows={2} />
          ) : filteredRows.length === 0 ? (
            <div className="rounded-2xl border border-line bg-white p-6 text-center text-xs text-muted">
              No matching inventory items. Tap <strong>Add Product</strong> or <strong>Scan Barcode</strong> to stock your central warehouse.
            </div>
          ) : (
            pagedRows.map((r) => {
              const catName =
                activeCategories.find((c) => c.id === r.variant?.product?.category_id)?.name ??
                null;
              const primaryImage =
                r.variant?.product?.images?.find((img) => img.is_primary)?.public_url ??
                r.variant?.product?.images?.[0]?.public_url ??
                null;
              const isProductLive =
                (r.variant?.product?.is_active ?? true) && (r.variant?.is_active ?? true);
              const previewUrl = resolveProductImageUrl(
                r.variant?.product?.name ?? 'Product',
                catName ?? 'General',
                primaryImage,
              );
              const isEditingThisRow = editingRowId === r.id && editDraft !== null;

              return (
                <div
                  key={r.id}
                  className="space-y-3 rounded-2xl border border-line bg-white p-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <img
                        src={previewUrl}
                        alt={r.variant?.product?.name ?? 'Product'}
                        className="h-11 w-11 shrink-0 rounded-xl border border-line bg-tint object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-sm font-extrabold text-ink">
                            {r.variant?.product?.name ?? 'Product'} ({r.variant?.package_size})
                          </p>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              !isProductLive
                                ? 'bg-disabled text-muted'
                                : r.available_qty <= 0
                                  ? 'bg-warn-bg text-warn-ink'
                                  : 'bg-tint text-brand'
                            }`}
                          >
                            {!isProductLive
                              ? 'Draft / Disabled'
                              : r.available_qty <= 0
                                ? 'OOS'
                                : 'Live'}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted">
                          {catName ? `${catName} • ` : ''}
                          SKU: {r.variant?.sku} • {formatPaiseToInr(r.variant?.selling_price_paise ?? 0)}
                          {(r.variant?.mrp_paise ?? 0) > (r.variant?.selling_price_paise ?? 0)
                            ? ` (MRP ${formatPaiseToInr(r.variant?.mrp_paise ?? 0)})`
                            : ''}{' '}
                          • Min: {r.min_stock_threshold}
                        </p>
                        <p className="mt-1 text-[11px] font-semibold text-ink">
                          Physical: {r.physical_qty} • Reserved: {r.reserved_qty} • Damaged:{' '}
                          {r.damaged_qty} • Expired: {r.expired_qty} •{' '}
                          <span
                            className={
                              r.available_qty <= r.min_stock_threshold ? 'text-gold' : 'text-brand'
                            }
                          >
                            Available: {r.available_qty}
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {canAdjustStock ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void handleAdjust(r.variant_id, 'INWARD', 10, 'Quick inward +10')
                            }
                            className="rounded-xl border border-brand/30 bg-tint px-2.5 py-1.5 text-[11px] font-bold text-brand transition hover:bg-brand hover:text-white"
                          >
                            +10 Inward
                          </button>
                          <button
                            type="button"
                            onClick={() => void receiveStockWithSupplier(r.variant_id)}
                            className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] transition ${BTN_ACTION_GOLD}`}
                          >
                            <PackagePlus className="h-3 w-3" />
                            Receive
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleAdjust(r.variant_id, 'REDUCTION', -1, 'Manual reduction')
                            }
                            className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${BTN_SECONDARY}`}
                          >
                            -1
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleAdjust(r.variant_id, 'DAMAGED', 1, 'Damaged stock')
                            }
                            className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${BTN_WARN}`}
                          >
                            <AlertTriangle className="h-3 w-3" />
                            Damaged
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleAdjust(r.variant_id, 'EXPIRED', 1, 'Expired stock')
                            }
                            className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${BTN_DANGER}`}
                          >
                            Expired
                          </button>
                          <button
                            type="button"
                            onClick={() => void updateTargetLevel(r)}
                            className={`rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition ${BTN_SECONDARY}`}
                          >
                            Target +10
                          </button>
                          <button
                            type="button"
                            onClick={() => void updateMinThreshold(r.id, r.min_stock_threshold)}
                            className={`rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition ${BTN_SECONDARY}`}
                          >
                            Min +5
                          </button>
                        </>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditingThisRow) {
                            setEditingRowId(null);
                            setEditDraft(null);
                          } else {
                            startEditingRow(r);
                          }
                        }}
                        className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${BTN_SECONDARY}`}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void publishProductRow(r)}
                        className={`rounded-xl px-2.5 py-1.5 text-[11px] transition ${BTN_ACTION_GOLD}`}
                      >
                        Publish / Go Live
                      </button>
                      <button
                        type="button"
                        onClick={() => void archiveProductRow(r)}
                        className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${BTN_WARN}`}
                      >
                        <Archive className="h-3 w-3" />
                        Archive
                      </button>
                      <button
                        type="button"
                        onClick={() => void restoreProductRow(r)}
                        className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${BTN_SECONDARY}`}
                      >
                        <RotateCcw className="h-3 w-3" />
                        Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleVariantAvailability(r)}
                        className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${
                          r.variant?.is_active === false
                            ? toggleStatusButtonClass(true)
                            : BTN_WARN
                        }`}
                      >
                        {r.variant?.is_active === false ? 'Enable / Restore' : 'Disable / OOS'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteInventoryItem(r)}
                        className={`rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${BTN_DANGER}`}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                  {isEditingThisRow && editDraft ? (
                    <CatalogProductEditor
                      draft={editDraft}
                      onChange={setEditDraft}
                      categories={activeCategories}
                      brands={brandsQuery.data ?? []}
                      existingSkus={existingSkus}
                      showStockTargets
                      saving={savingEdit}
                      onSave={() => void saveInventoryItemEdit(r)}
                      onCancel={() => {
                        setEditingRowId(null);
                        setEditDraft(null);
                      }}
                    />
                  ) : null}
                </div>
              );
            })
          )}

          {filteredRows.length > 0 ? (
            <div className="flex items-center justify-between rounded-2xl border border-line bg-white p-3 text-xs">
              <p className="font-semibold text-muted">
                Showing {safePage * pageSize + 1}–{Math.min(filteredRows.length, (safePage + 1) * pageSize)} of{' '}
                {filteredRows.length} products
              </p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={safePage === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="rounded-lg border border-line px-2.5 py-1 font-bold text-ink disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={safePage >= pageCount - 1}
                  onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                  className="rounded-lg border border-line px-2.5 py-1 font-bold text-ink disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === 'add' ? (
        <form onSubmit={handleCreateProduct} className="space-y-4 rounded-2xl border border-line bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
            <div>
              <h2 className="text-base font-extrabold text-ink">Create Product &amp; Variant</h2>
              <p className="text-xs text-muted">
                Add a new item, set its pack size &amp; price, and add opening stock to list it in the store.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-tint px-3 py-2 text-xs font-bold text-brand hover:bg-tint/80"
            >
              <ScanBarcode className="h-3.5 w-3.5" />
              Scan Camera
            </button>
          </div>

          {/* Optional Search Web & Load panel */}
          <div className="space-y-2 rounded-xl border border-line bg-tint/70 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                <Globe className="h-3.5 w-3.5 text-brand" />
                <span>Search Web &amp; Auto-Fill Details</span>
              </div>
              <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-muted">
                Optional
              </span>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={webSearchQuery}
                onChange={(e) => setWebSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleWebSearch();
                  }
                }}
                placeholder="Search Open Food Facts catalog (e.g. Parle G, Maggi, 8901058851298)"
                className="min-w-0 flex-1 rounded-xl border border-line bg-white px-3 py-2 text-xs focus:border-brand focus:outline-none"
              />
              <button
                type="button"
                disabled={webSearching}
                onClick={() => void handleWebSearch()}
                className="inline-flex items-center gap-1 rounded-xl bg-ink px-3 py-2 text-xs font-bold text-white hover:bg-ink disabled:opacity-60"
              >
                {webSearching ? <Spinner size="sm" /> : <Search className="h-3.5 w-3.5" />}
                Search Web
              </button>
            </div>
            {webSearchError ? (
              <p className="text-[11px] font-medium text-warn-ink">{webSearchError}</p>
            ) : null}
            {webResults.length > 0 ? (
              <div className="max-h-56 space-y-1.5 overflow-y-auto pt-1">
                {webResults.map((item, idx) => (
                  <div
                    key={`${item.barcode ?? item.name}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-line bg-white p-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          className="h-9 w-9 shrink-0 rounded-lg border border-line bg-tint object-contain"
                        />
                      ) : (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-tint text-[10px] font-bold text-muted/60">
                          IMG
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-ink">{item.name}</p>
                        <p className="truncate text-[10px] text-muted">
                          {[item.brandName, item.packageSize, item.barcode].filter(Boolean).join(' • ') ||
                            item.source.replace(/_/g, ' ')}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => applyExternalDraft(item)}
                      className="shrink-0 rounded-lg bg-cta px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-cta"
                    >
                      Load
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          {/* Section 1: Product Basics */}
          <div className="space-y-3 rounded-xl border border-line bg-bg/50 p-3.5">
            <p className="text-xs font-extrabold uppercase tracking-wide text-brand">
              1. Product Details
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="inv-product-name" className="block text-xs font-bold text-ink">
                  Product Name <span className="text-error">*</span>
                </label>
                <input
                  id="inv-product-name"
                  type="text"
                  required
                  value={productName}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    setProductName(nextName);
                    if (!skuEditedManually) {
                      syncAutoSku({ name: nextName });
                    }
                  }}
                  placeholder="Product Name (e.g. Nandini Fresh Milk)"
                  className="w-full rounded-xl border border-line bg-white px-3 py-2 text-xs focus:border-brand focus:outline-none"
                />
                <p className="text-[11px] text-muted">Name customers see in the app.</p>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="inv-product-category" className="block text-xs font-bold text-ink">
                    Category <span className="text-error">*</span>
                  </label>
                  <span className="text-[10px] font-semibold text-muted">
                    {activeCategories.length} active
                  </span>
                </div>
                <select
                  id="inv-product-category"
                  aria-label="Product Category"
                  value={resolvedCategory?.id ?? ''}
                  onChange={(e) => setSelectedCategoryId(e.target.value)}
                  className="w-full rounded-xl border border-line bg-white px-3 py-2 text-xs font-semibold text-ink focus:border-brand focus:outline-none"
                >
                  {activeCategories.length === 0 ? (
                    <option value="">
                      {categoriesQuery.isLoading ? 'Loading categories…' : 'No active categories — add in Admin'}
                    </option>
                  ) : (
                    activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))
                  )}
                </select>
                <p className="text-[11px] text-muted">Only active Admin categories are listed.</p>
              </div>

              {storefronts.length > 0 ? (
                <div className="space-y-1">
                  <label htmlFor="inv-storefront-town" className="block text-xs font-bold text-ink">
                    Storefront Town
                  </label>
                  <select
                    id="inv-storefront-town"
                    aria-label="Storefront Town"
                    value={targetTownId || currentStorefront?.id || ''}
                    onChange={(e) => setTargetTownId(e.target.value)}
                    className="w-full rounded-xl border border-line bg-white px-3 py-2 text-xs font-semibold text-ink focus:border-brand focus:outline-none"
                  >
                    {storefronts.map((sf) => (
                      <option key={sf.id} value={sf.id} disabled={!sf.isOperating}>
                        {sf.isOperating ? sf.name : `${sf.name} (Not operating)`}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-muted">
                    Operating storefront defaults first; inactive towns are disabled.
                  </p>
                </div>
              ) : null}

              <div className="space-y-1">
                <span className="block text-xs font-bold text-ink">Product Photo (Optional)</span>
                <div className="flex items-center gap-2">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line bg-white px-3 py-2 text-xs font-semibold text-ink hover:border-brand">
                    {imageUrl ? (
                      <img src={imageUrl} alt="Product preview" className="h-6 w-6 shrink-0 rounded object-cover" />
                    ) : (
                      <ImagePlus className="h-4 w-4 shrink-0 text-brand" />
                    )}
                    <span className="truncate">
                      {uploadingImg
                        ? 'Compressing & Uploading...'
                        : imageUrl
                          ? 'Image Ready (Tap to change)'
                          : 'Upload Product Photo'}
                    </span>
                    <input type="file" accept="image/*" onChange={(e) => void handleImageFile(e)} className="hidden" />
                  </label>
                  {imageUrl ? (
                    <button
                      type="button"
                      onClick={() => setImageUrl(null)}
                      className="rounded-xl border border-line bg-white px-2.5 py-2 text-[11px] font-bold text-error"
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
                <p className="text-[11px] text-muted">Compressed automatically before upload.</p>
              </div>
            </div>
          </div>

          {/* Section 2: Pack, Variant & Codes */}
          <div className="space-y-3 rounded-xl border border-line bg-bg/50 p-3.5">
            <p className="text-xs font-extrabold uppercase tracking-wide text-brand">
              2. Pack, Variant &amp; Codes
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="inv-package-size" className="block text-xs font-bold text-ink">
                    Pack Size &amp; Unit <span className="text-error">*</span>
                  </label>
                  <span className="rounded-full bg-tint px-2 py-0.5 text-[10px] font-bold text-brand">
                    Shows as: {formattedPackSize}
                  </span>
                </div>
                <div className="flex gap-2">
                  <input
                    id="inv-package-size"
                    type="text"
                    inputMode="decimal"
                    required
                    value={packQty}
                    onChange={(e) => handlePackQtyChange(e.target.value)}
                    placeholder="Package Size (e.g. 500)"
                    className="min-w-0 flex-1 rounded-xl border border-line bg-white px-3 py-2 text-xs focus:border-brand focus:outline-none"
                  />
                  <select
                    id="inv-package-unit"
                    aria-label="Pack Unit"
                    value={packUnit}
                    onChange={(e) => {
                      const nextUnit = e.target.value;
                      setPackUnit(nextUnit);
                      if (!skuEditedManually) {
                        syncAutoSku({ unit: nextUnit });
                      }
                    }}
                    className="w-36 shrink-0 rounded-xl border border-line bg-white px-2.5 py-2 text-xs font-semibold text-ink focus:border-brand focus:outline-none"
                  >
                    {PACK_UNITS.map((u) => (
                      <option key={u.value} value={u.value}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="text-[11px] text-muted">
                  Enter number + pick unit: grams (g), kg, ml, liters (L), pack, or piece.
                </p>
              </div>

              <div className="space-y-1">
                <label htmlFor="inv-variant-name" className="block text-xs font-bold text-ink">
                  Variant Label
                </label>
                <input
                  id="inv-variant-name"
                  type="text"
                  value={variantName}
                  onChange={(e) => {
                    const nextVariant = e.target.value;
                    setVariantName(nextVariant);
                    if (!skuEditedManually) {
                      syncAutoSku({ variant: nextVariant });
                    }
                  }}
                  placeholder="e.g. Standard, Full Cream, Salted"
                  className="w-full rounded-xl border border-line bg-white px-3 py-2 text-xs focus:border-brand focus:outline-none"
                />
                <p className="text-[11px] text-muted">Distinguishes flavors or pack styles of the same item.</p>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="inv-sku" className="block text-xs font-bold text-ink">
                    Item Code (SKU) <span className="text-error">*</span>
                  </label>
                  {!skuEditedManually && sku ? (
                    <span className="rounded-full bg-tint px-2 py-0.5 text-[10px] font-bold text-brand">
                      Auto-generated
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSkuEditedManually(false);
                        syncAutoSku();
                      }}
                      className="text-[11px] font-bold text-brand hover:underline"
                    >
                      Auto-fill
                    </button>
                  )}
                </div>
                <input
                  id="inv-sku"
                  type="text"
                  required
                  value={sku}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSku(val);
                    setSkuEditedManually(val.trim() !== '');
                  }}
                  placeholder="SKU (e.g. MILK-500ML)"
                  className="w-full rounded-xl border border-line bg-white px-3 py-2 text-xs uppercase focus:border-brand focus:outline-none"
                />
                <p className="text-[11px] text-muted">
                  Auto-generated from product name &amp; pack size (editable).
                </p>
              </div>

              <div className="space-y-1">
                <label htmlFor="inv-barcode" className="block text-xs font-bold text-ink">
                  Barcode (Optional)
                </label>
                <input
                  id="inv-barcode"
                  type="text"
                  value={barcode}
                  onChange={(e) => {
                    const nextCode = e.target.value;
                    setBarcode(nextCode);
                    if (!skuEditedManually) {
                      syncAutoSku({ code: nextCode });
                    }
                  }}
                  placeholder="Barcode (EAN-13 / UPC / Code-128)"
                  className="w-full rounded-xl border border-line bg-white px-3 py-2 text-xs focus:border-brand focus:outline-none"
                />
                <p className="text-[11px] text-muted">Number below pack barcode lines, or use Scan Camera.</p>
              </div>
            </div>
          </div>

          {/* Section 3: Pricing & Opening Stock */}
          <div className="space-y-3 rounded-xl border border-line bg-bg/50 p-3.5">
            <p className="text-xs font-extrabold uppercase tracking-wide text-brand">
              3. Pricing &amp; Opening Stock
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor="inv-mrp" className="block text-xs font-bold text-ink">
                  MRP (₹) <span className="text-error">*</span>
                </label>
                <input
                  id="inv-mrp"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={mrpInr}
                  onChange={(e) => setMrpInr(e.target.value)}
                  placeholder="MRP (₹)"
                  className="w-full rounded-xl border border-line bg-white px-3 py-2 text-xs focus:border-brand focus:outline-none"
                />
                <p className="text-[11px] text-muted">Printed maximum retail price.</p>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="inv-selling-price" className="block text-xs font-bold text-ink">
                    Selling Price (₹) <span className="text-error">*</span>
                  </label>
                  {hasInvalidPrice ? (
                    <span className="text-[10px] font-bold text-error">Exceeds MRP</span>
                  ) : discountPct !== null ? (
                    <span className="rounded-full bg-tint px-2 py-0.5 text-[10px] font-bold text-brand">
                      {discountPct > 0 ? `${discountPct}% off` : 'At MRP'}
                    </span>
                  ) : null}
                </div>
                <input
                  id="inv-selling-price"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={priceInr}
                  onChange={(e) => setPriceInr(e.target.value)}
                  placeholder="Selling Price (₹)"
                  className={`w-full rounded-xl border bg-white px-3 py-2 text-xs focus:outline-none ${
                    hasInvalidPrice ? 'border-error' : 'border-line focus:border-brand'
                  }`}
                />
                <p className={`text-[11px] ${hasInvalidPrice ? 'font-semibold text-error' : 'text-muted'}`}>
                  {hasInvalidPrice
                    ? 'Selling Price cannot be higher than MRP.'
                    : 'Final price customers pay.'}
                </p>
              </div>

              <div className="space-y-1">
                <label htmlFor="inv-initial-qty" className="block text-xs font-bold text-ink">
                  Opening Stock Qty
                </label>
                <input
                  id="inv-initial-qty"
                  type="number"
                  min="0"
                  value={initialQty}
                  onChange={(e) => setInitialQty(e.target.value)}
                  placeholder="Initial Stock Qty"
                  className="w-full rounded-xl border border-line bg-white px-3 py-2 text-xs focus:border-brand focus:outline-none"
                />
                <p className="text-[11px] text-muted">Units currently ready in warehouse.</p>
              </div>

              <div className="space-y-1">
                <label htmlFor="inv-batch" className="block text-xs font-bold text-ink">
                  Batch Number (Optional)
                </label>
                <input
                  id="inv-batch"
                  type="text"
                  value={batchNumber}
                  onChange={(e) => setBatchNumber(e.target.value)}
                  placeholder="Batch Number"
                  className="w-full rounded-xl border border-line bg-white px-3 py-2 text-xs focus:border-brand focus:outline-none"
                />
                <p className="text-[11px] text-muted">Supplier lot tag for inward tracking.</p>
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="inv-expiry" className="block text-xs font-bold text-ink">
                  Expiry Date (Optional)
                </label>
                <input
                  id="inv-expiry"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="w-full rounded-xl border border-line bg-white px-3 py-2 text-xs focus:border-brand focus:outline-none"
                />
                <p className="text-[11px] text-muted">Leave blank for items that do not expire.</p>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={hasInvalidPrice}
            className={`w-full rounded-xl py-3 text-xs font-extrabold transition ${BTN_SUBMIT}`}
          >
            Save Product &amp; Stock Inward
          </button>
        </form>
      ) : null}

      {tab === 'counts' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-white p-3">
            <div>
              <h2 className="text-sm font-extrabold text-ink">Stock Count Sheet</h2>
              <p className="text-[11px] text-muted">
                Count physically, review variances, then post. Posting adjusts stock and writes
                movement &amp; audit entries.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void startStockCount()}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs transition ${BTN_ACTION_GOLD}`}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              Start new count
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-[280px,1fr]">
            <div className="space-y-1.5">
              {stockCountsQuery.isLoading ? (
                <LoadingRegion label="Loading stock counts…" className="space-y-1.5">
                  {Array.from({ length: 3 }, (_, index) => (
                    <Skeleton key={index} className="h-16 w-full rounded-xl" />
                  ))}
                </LoadingRegion>
              ) : (stockCountsQuery.data ?? []).length === 0 ? (
                <p className="rounded-2xl border border-line bg-white p-4 text-xs text-muted">
                  No stock counts yet.
                </p>
              ) : (
                (stockCountsQuery.data ?? []).map((count) => (
                  <button
                    key={count.id}
                    type="button"
                    onClick={() => setActiveCountId(count.id)}
                    className={`w-full rounded-xl border p-2.5 text-left text-xs ${
                      activeCountId === count.id
                        ? 'border-brand bg-tint'
                        : 'border-line bg-white'
                    }`}
                  >
                    <p className="font-extrabold text-ink">
                      {count.status} • {new Date(count.created_at).toLocaleString('en-IN')}
                    </p>
                    <p className="text-[10px] text-muted">
                      {count.posted_at
                        ? `Posted ${new Date(count.posted_at).toLocaleString('en-IN')}`
                        : 'Draft — not posted'}
                    </p>
                  </button>
                ))
              )}
            </div>

            <div className="space-y-2">
              {activeCountId ? (
                <>
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-ink">
                      {countItemsQuery.data?.length ?? 0} item(s) in this sheet
                    </p>
                    <button
                      type="button"
                      onClick={() => void postStockCount(activeCountId)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${BTN_SUBMIT}`}
                    >
                      Post count
                    </button>
                  </div>
                  <div className="max-h-[28rem] space-y-1.5 overflow-y-auto pr-1">
                    {countItemsQuery.isLoading ? (
                      <LoadingRegion label="Loading count sheet…" className="space-y-1.5">
                        {Array.from({ length: 4 }, (_, index) => (
                          <Skeleton key={index} className="h-14 w-full rounded-xl" />
                        ))}
                      </LoadingRegion>
                    ) : null}
                    {(countItemsQuery.data ?? []).map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-line bg-white p-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-ink">
                            {item.variant?.product?.name ?? item.variant?.variant_name ?? 'Item'}
                          </p>
                          <p className="text-[10px] text-muted">
                            {item.variant?.sku} • Recorded {item.recorded_qty}
                          </p>
                        </div>
                        <label className="flex shrink-0 items-center gap-1 text-[10px] font-bold text-muted">
                          Counted
                          <input
                            type="number"
                            min="0"
                            defaultValue={item.counted_qty ?? ''}
                            onChange={(e) => void saveCountedQty(item.id, e.target.value)}
                            className="w-16 rounded-lg border border-line px-2 py-1 text-xs"
                          />
                        </label>
                        <span
                          className={`w-14 shrink-0 text-right text-[11px] font-extrabold ${
                            item.variance_qty === 0
                              ? 'text-muted'
                              : item.variance_qty > 0
                                ? 'text-brand'
                                : 'text-error'
                          }`}
                        >
                          {item.variance_qty > 0 ? `+${item.variance_qty}` : item.variance_qty}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <p className="rounded-2xl border border-line bg-white p-4 text-xs text-muted">
                  Select a count sheet on the left, or start a new count.
                </p>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'movements' ? (
        <div className="space-y-2">
          {movementsQuery.isLoading ? (
            <CardListSkeleton label="Loading stock movements…" count={4} compact rows={2} />
          ) : null}
          {(movementsQuery.data ?? []).map((m) => (
            <div
              key={m.id}
              className="flex items-center justify-between rounded-2xl border border-line bg-white p-3 text-xs"
            >
              <div>
                <p className="font-bold text-ink">
                  {m.movement_type} ({m.qty_delta > 0 ? `+${m.qty_delta}` : m.qty_delta})
                </p>
                <p className="text-[11px] text-muted">
                  {m.reason} • {m.previous_qty} → {m.new_qty}
                </p>
              </div>
              <span className="text-[10px] text-muted/60">
                {new Date(m.created_at).toLocaleString('en-IN')}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {tab === 'bulk' ? (
        <div className="space-y-2">
          <h2 className="text-sm font-extrabold text-ink">Bulk CSV Product Upload</h2>
          <AddStockPanel
            userId={user.id}
            existing={existingVariants}
            createRow={createImportedProduct}
            updateRow={updateImportedProduct}
            onFinished={invalidateCatalogCaches}
          />
        </div>
      ) : null}

      <BarcodeScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(res) => void handleBarcodeDetected(res)}
      />
    </div>
  );
}
