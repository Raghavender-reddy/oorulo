import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Boxes,
  Download,
  Globe,
  History,
  ImagePlus,
  Loader2,
  PackagePlus,
  ScanBarcode,
  Search,
  Upload,
} from 'lucide-react';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { checkHasPermission, useAuth } from '@/features/auth';
import { BarcodeScannerModal, type BarcodeScanResult } from '@/features/barcode-scanner/ui/BarcodeScannerModal';
import { useTownContext } from '@/features/town-discovery';
import { storageProvider } from '@/shared/config/container';
import {
  lookupBarcodeAcrossSources,
  searchWebProducts,
  type ExternalProductDraft,
} from '@/shared/lib/barcodeLookup';
import { formatPaiseToInr } from '@/shared/lib/format';
import { parseBulkProductCsv } from '@/shared/lib/inventory';
import { MART_CATEGORIES } from '@/shared/lib/martCategories';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { WorkspaceHeader, WorkspaceUnauthorized } from '@/shared/ui/WorkspaceHeader';

type InventoryTab = 'stock' | 'add' | 'movements' | 'bulk';

const CENTRAL_WAREHOUSE_ID = 'e1000000-0000-4000-8000-000000000001';

function suggestSkuFromName(name: string, code?: string): string {
  const words = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);
  const prefix = words.length > 0 ? words.join('-') : 'ITEM';
  const suffix = code ? code.slice(-4) : String(Date.now()).slice(-4);
  return `${prefix}-${suffix}`;
}

interface InventoryRow {
  readonly id: string;
  readonly variant_id: string;
  readonly physical_qty: number;
  readonly reserved_qty: number;
  readonly damaged_qty: number;
  readonly expired_qty: number;
  readonly available_qty: number;
  readonly min_stock_threshold: number;
  readonly variant: {
    readonly id: string;
    readonly sku: string;
    readonly variant_name: string;
    readonly package_size: string;
    readonly selling_price_paise: number;
    readonly is_active?: boolean;
    readonly product: {
      readonly id?: string;
      readonly name: string;
      readonly is_active?: boolean;
      readonly legacy_listing_id?: string | null;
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

export function InventoryWorkspacePage() {
  const { user, capabilities } = useAuth();
  const { activeTown, launchedTowns } = useTownContext();
  const client = getSupabaseClient();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<InventoryTab>('stock');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'oos'>('all');

  const canAdjustStock = checkHasPermission(capabilities.permissions, 'INVENTORY_ADJUST');

  // Add Product + Variant form state
  const [barcode, setBarcode] = useState('');
  const [barcodeFormat, setBarcodeFormat] = useState<BarcodeScanResult['format']>('EAN_13');
  const [productName, setProductName] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Grocery Essentials');
  const [targetTownId, setTargetTownId] = useState('');
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [editItemName, setEditItemName] = useState('');
  const [editItemPriceInr, setEditItemPriceInr] = useState('');
  const [sku, setSku] = useState('');
  const [variantName, setVariantName] = useState('Standard');
  const [packageSize, setPackageSize] = useState('500 g');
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
  const [csvText, setCsvText] = useState(
    'name,sku,variant_name,package_size,mrp_inr,selling_inr,barcode,initial_stock\nSona Masoori Rice,RICE-5KG,5 kg Bag,5 kg,320,289,8901234567890,25',
  );

  const categoriesQuery = useQuery({
    queryKey: ['inventory-ws', 'categories'],
    enabled: Boolean(user && capabilities.canAccessInventory),
    queryFn: async () => {
      const { data } = await client
        .from('categories')
        .select('id, name, slug, is_active')
        .eq('is_active', true)
        .order('sort_order');
      return (data ?? []) as Array<{ id: string; name: string; slug: string; is_active: boolean }>;
    },
  });

  const inventoryQuery = useQuery({
    queryKey: ['inventory-ws', 'stock'],
    enabled: Boolean(user && capabilities.canAccessInventory),
    queryFn: async () => {
      const { data, error } = await client
        .from('inventory')
        .select(
          'id, variant_id, physical_qty, reserved_qty, damaged_qty, expired_qty, available_qty, min_stock_threshold, variant:product_variants(id, sku, variant_name, package_size, selling_price_paise, is_active, product:products(id, name, is_active, legacy_listing_id))',
        )
        .order('updated_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as unknown as InventoryRow[];
    },
  });

  const movementsQuery = useQuery({
    queryKey: ['inventory-ws', 'movements'],
    enabled: Boolean(user && capabilities.canAccessInventory && tab === 'movements'),
    queryFn: async () => {
      const { data, error } = await client
        .from('stock_movements')
        .select('id, movement_type, qty_delta, previous_qty, new_qty, reason, created_at')
        .order('created_at', { ascending: false })
        .limit(60);
      if (error) throw error;
      return (data ?? []) as MovementRow[];
    },
  });

  if (!user || !capabilities.canAccessInventory) {
    return <WorkspaceUnauthorized workspaceName="OoruLo Inventory Workspace" />;
  }

  const applyExternalDraft = (draft: ExternalProductDraft, fallbackBarcode?: string) => {
    const resolvedBarcode = (draft.barcode ?? fallbackBarcode ?? '').trim();
    setProductName(draft.name);
    setPackageSize(draft.packageSize || '1 unit');
    if (resolvedBarcode) {
      setBarcode(resolvedBarcode);
    }
    setImageUrl(draft.imageUrl);
    setSku(suggestSkuFromName(draft.name, resolvedBarcode));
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
    setFeedback(`Scanned ${scan.format}: ${scan.code}. Searching OoruLo & web databases...`);

    const outcome = await lookupBarcodeAcrossSources(client, scan.code);

    if (outcome.found && outcome.source === 'OORULO_INTERNAL' && outcome.internalVariant) {
      const v = outcome.internalVariant;
      setProductName(v.product?.name ?? '');
      setSku(v.sku ?? '');
      setVariantName(v.variant_name ?? 'Standard');
      setPackageSize(v.package_size ?? '');
      setMrpInr(String((v.mrp_paise ?? 0) / 100));
      setPriceInr(String((v.selling_price_paise ?? 0) / 100));
      setFeedback(`Loaded existing OoruLo variant (${v.sku}). You can replenish stock below or in Stock & Levels.`);
    } else if (outcome.found && outcome.draft) {
      applyExternalDraft(outcome.draft, scan.code);
    } else {
      setWebSearchQuery(scan.code);
      setFeedback(
        `Barcode ${scan.code} not found in OoruLo or Open Food/Beauty Facts. Use "Search Web & Load" by product name below or enter manually.`,
      );
    }
  };

  const handleImageFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    const res = await storageProvider.uploadCompressedImage(file, 'catalog');
    setUploadingImg(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setImageUrl(res.value.publicUrl);
    setFeedback('Compressed WebP image uploaded.');
  };

  const handleAdjust = async (
    variantId: string,
    movementType: 'INWARD' | 'REDUCTION' | 'DAMAGED' | 'EXPIRED',
    delta: number,
    reason: string,
  ) => {
    setFeedback(null);
    const { error } = await client.rpc('adjust_stock_atomic', {
      p_warehouse_id: CENTRAL_WAREHOUSE_ID,
      p_variant_id: variantId,
      p_movement_type: movementType,
      p_qty_delta: delta,
      p_reason: reason,
    });
    if (error) {
      setFeedback(error.message);
      return;
    }
    setFeedback(`Stock updated (${movementType}: ${delta}).`);
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'stock'] });
  };

  const handleCreateProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!productName.trim() || !sku.trim()) return;
    setFeedback(null);

    const matchedDbCategory = (categoriesQuery.data ?? []).find(
      (c) => c.name.toLowerCase() === selectedCategory.trim().toLowerCase(),
    );

    const slug = `${productName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
    const { data: prod, error: prodErr } = await client
      .from('products')
      .insert({
        name: productName.trim(),
        slug,
        category_id: matchedDbCategory?.id ?? null,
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
        package_size: packageSize.trim() || '1 unit',
        mrp_paise: Math.max(0, Math.round(Number(mrpInr) * 100)),
        selling_price_paise: Math.max(0, Math.round(Number(priceInr) * 100)),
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
    if (qty > 0) {
      await client.rpc('adjust_stock_atomic', {
        p_warehouse_id: CENTRAL_WAREHOUSE_ID,
        p_variant_id: variant.id,
        p_movement_type: 'INWARD',
        p_qty_delta: qty,
        p_reason: 'Initial stock inward',
        p_batch_number: batchNumber.trim() || null,
        p_expiry_date: expiryDate || null,
      });
    }

    // Sync catalog product directly into the active/selected town storefront listings so customers see it right away
    const resolvedTownId = targetTownId || activeTown?.id || launchedTowns[0]?.id || null;
    const { error: syncErr } = await client.rpc('sync_variant_to_storefront_listing', {
      p_product_id: prod.id,
      p_variant_id: variant.id,
      p_town_id: resolvedTownId,
      p_category: selectedCategory,
      p_price_paise: Math.max(0, Math.round(Number(priceInr) * 100)),
      p_mrp_paise: Math.max(0, Math.round(Number(mrpInr) * 100)),
      p_image_url: imageUrl,
    });

    setProductName('');
    setSku('');
    setBarcode('');
    setImageUrl(null);
    setWebResults([]);
    setWebSearchQuery('');
    setFeedback(
      syncErr
        ? `Saved in inventory, but storefront sync failed: ${syncErr.message}`
        : 'Product, variant, barcode, initial stock & customer storefront listing saved.',
    );
    setTab('stock');
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'stock'] });
    void queryClient.invalidateQueries({ queryKey: ['listings', 'nearby'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'products'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'listings'] });
  };

  const handleBulkCsv = async (e: FormEvent) => {
    e.preventDefault();
    const rows = parseBulkProductCsv(csvText);
    if (rows.length === 0) {
      setFeedback('No valid CSV rows found.');
      return;
    }
    let imported = 0;
    for (const row of rows) {
      const slug = `${row.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Math.random().toString(36).slice(2, 6)}`;
      const { data: prod } = await client
        .from('products')
        .insert({ name: row.name, slug, created_by: user.id })
        .select('id')
        .single();
      if (!prod) continue;

      const { data: variant } = await client
        .from('product_variants')
        .insert({
          product_id: prod.id,
          sku: row.sku.toUpperCase(),
          variant_name: row.variantName,
          package_size: row.packageSize,
          mrp_paise: row.mrpPaise,
          selling_price_paise: row.sellingPricePaise,
        })
        .select('id')
        .single();
      if (!variant) continue;

      if (row.barcode) {
        await client.from('product_barcodes').insert({
          variant_id: variant.id,
          barcode: row.barcode,
          barcode_format: 'EAN_13',
        });
      }
      if (row.initialStock > 0) {
        await client.rpc('adjust_stock_atomic', {
          p_warehouse_id: CENTRAL_WAREHOUSE_ID,
          p_variant_id: variant.id,
          p_movement_type: 'INWARD',
          p_qty_delta: row.initialStock,
          p_reason: 'CSV bulk inward',
        });
      }
      imported += 1;
    }
    setFeedback(`Imported ${imported} / ${rows.length} products.`);
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'stock'] });
  };

  const toggleVariantAvailability = async (
    variantId: string,
    currentlyActive: boolean,
    legacyListingId?: string | null,
  ) => {
    const next = !currentlyActive;
    const { error } = await client
      .from('product_variants')
      .update({ is_active: next })
      .eq('id', variantId);
    if (!error && legacyListingId) {
      await client.from('listings').update({ is_available: next }).eq('id', legacyListingId);
    }
    setFeedback(error ? error.message : `Item ${next ? 'enabled & restored' : 'disabled / marked OOS'}.`);
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'stock'] });
    void queryClient.invalidateQueries({ queryKey: ['listings', 'nearby'] });
  };

  const saveInventoryItemEdit = async (row: InventoryRow) => {
    if (!editItemName.trim() || !row.variant?.product?.id) return;
    const nextPricePaise = Math.max(0, Math.round(Number(editItemPriceInr) * 100));
    const { error } = await client
      .from('products')
      .update({ name: editItemName.trim() })
      .eq('id', row.variant.product.id);
    if (error) {
      setFeedback(error.message);
      return;
    }
    await client
      .from('product_variants')
      .update({ selling_price_paise: nextPricePaise })
      .eq('id', row.variant_id);
    if (row.variant.product.legacy_listing_id) {
      await client
        .from('listings')
        .update({ title: editItemName.trim(), price_paise: nextPricePaise })
        .eq('id', row.variant.product.legacy_listing_id);
    }
    setEditingRowId(null);
    setFeedback('Product name and price updated across inventory & storefront.');
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'stock'] });
    void queryClient.invalidateQueries({ queryKey: ['listings', 'nearby'] });
  };

  const deleteInventoryItem = async (row: InventoryRow) => {
    const prodId = row.variant?.product?.id;
    const listingId = row.variant?.product?.legacy_listing_id;
    if (listingId) {
      await client.from('listings').delete().eq('id', listingId);
    }
    if (prodId) {
      const { error } = await client.from('products').delete().eq('id', prodId);
      setFeedback(error ? error.message : 'Product deleted from catalog & storefront.');
    }
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'stock'] });
    void queryClient.invalidateQueries({ queryKey: ['listings', 'nearby'] });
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
    link.download = 'oorulo-inventory-report.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const rows = inventoryQuery.data ?? [];
  const filteredRows = rows.filter((r) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesText =
      !q ||
      (r.variant?.sku ?? '').toLowerCase().includes(q) ||
      (r.variant?.product?.name ?? '').toLowerCase().includes(q);
    if (!matchesText) return false;
    if (stockFilter === 'low') return r.available_qty > 0 && r.available_qty <= r.min_stock_threshold;
    if (stockFilter === 'oos') return r.available_qty === 0;
    return true;
  });
  const totalPhysical = rows.reduce((s, r) => s + r.physical_qty, 0);
  const totalAvailable = rows.reduce((s, r) => s + r.available_qty, 0);
  const totalReserved = rows.reduce((s, r) => s + r.reserved_qty, 0);
  const lowStockCount = rows.filter((r) => r.available_qty > 0 && r.available_qty <= r.min_stock_threshold).length;
  const oosCount = rows.filter((r) => r.available_qty === 0).length;

  return (
    <div className="space-y-4 pb-8">
      <WorkspaceHeader
        title="OoruLo Inventory Workspace"
        subtitle="Transaction-safe stock, barcode scanning, batches, expiry & R2 catalog images"
        badgeText="Inventory"
      />

      {/* Dashboard KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold text-slate-500">Variants</p>
          <p className="text-lg font-extrabold text-slate-900">{rows.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold text-slate-500">Physical</p>
          <p className="text-lg font-extrabold text-slate-900">{totalPhysical}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold text-slate-500">Available</p>
          <p className="text-lg font-extrabold text-emerald-700">{totalAvailable}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold text-slate-500">Reserved</p>
          <p className="text-lg font-extrabold text-sky-700">{totalReserved}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold text-slate-500">Low / OOS</p>
          <p className="text-lg font-extrabold text-amber-600">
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
            tab === 'stock' ? 'bg-emerald-600 text-white' : 'border border-slate-200 bg-white text-slate-700'
          }`}
        >
          <Boxes className="h-3.5 w-3.5" />
          Stock
        </button>
        <button
          type="button"
          onClick={() => setTab('add')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            tab === 'add' ? 'bg-emerald-600 text-white' : 'border border-slate-200 bg-white text-slate-700'
          }`}
        >
          <PackagePlus className="h-3.5 w-3.5" />
          Add Product
        </button>
        <button
          type="button"
          onClick={() => setScannerOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white"
        >
          <ScanBarcode className="h-3.5 w-3.5" />
          Scan Barcode
        </button>
        <button
          type="button"
          onClick={() => setTab('movements')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            tab === 'movements' ? 'bg-emerald-600 text-white' : 'border border-slate-200 bg-white text-slate-700'
          }`}
        >
          <History className="h-3.5 w-3.5" />
          Movements
        </button>
        <button
          type="button"
          onClick={() => setTab('bulk')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            tab === 'bulk' ? 'bg-emerald-600 text-white' : 'border border-slate-200 bg-white text-slate-700'
          }`}
        >
          <Upload className="h-3.5 w-3.5" />
          Bulk CSV
        </button>
      </div>

      {feedback ? (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
          {feedback}
        </p>
      ) : null}

      {tab === 'stock' ? (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 px-3 py-1.5">
              <Search className="h-3.5 w-3.5 text-slate-400" />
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
              onChange={(e) => setStockFilter(e.target.value as 'all' | 'low' | 'oos')}
              className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
            >
              <option value="all">All Stock</option>
              <option value="low">Low Stock</option>
              <option value="oos">Out of Stock</option>
            </select>
            <button
              type="button"
              onClick={exportInventoryCsv}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </div>

          {filteredRows.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
              No matching inventory items. Tap <strong>Add Product</strong> or <strong>Scan Barcode</strong> to stock your central warehouse.
            </div>
          ) : (
            filteredRows.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5"
              >
                <div className="min-w-0 flex-1">
                  {editingRowId === r.id ? (
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={editItemName}
                        onChange={(e) => setEditItemName(e.target.value)}
                        className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={editItemPriceInr}
                        onChange={(e) => setEditItemPriceInr(e.target.value)}
                        className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void saveInventoryItemEdit(r)}
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingRowId(null)}
                        className="rounded-lg bg-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <p className="text-sm font-extrabold text-slate-900">
                        {r.variant?.product?.name ?? 'Product'} ({r.variant?.package_size})
                      </p>
                      <p className="text-[11px] text-slate-500">
                        SKU: {r.variant?.sku} • {formatPaiseToInr(r.variant?.selling_price_paise ?? 0)} • Min: {r.min_stock_threshold}
                      </p>
                      <p className="mt-1 text-[11px] font-semibold text-slate-700">
                        Physical: {r.physical_qty} • Reserved: {r.reserved_qty} • Damaged: {r.damaged_qty} • Expired: {r.expired_qty} •{' '}
                        <span className={r.available_qty <= r.min_stock_threshold ? 'text-amber-600' : 'text-emerald-700'}>
                          Available: {r.available_qty}
                        </span>
                      </p>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {canAdjustStock ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleAdjust(r.variant_id, 'INWARD', 10, 'Quick inward +10')}
                        className="rounded-xl bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                      >
                        +10 Inward
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAdjust(r.variant_id, 'REDUCTION', -1, 'Manual reduction')}
                        className="rounded-xl bg-slate-100 px-2.5 py-1.5 text-[11px] font-bold text-slate-700"
                      >
                        -1
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAdjust(r.variant_id, 'DAMAGED', 1, 'Damaged stock')}
                        className="inline-flex items-center gap-1 rounded-xl bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-700"
                      >
                        <AlertTriangle className="h-3 w-3" />
                        Damaged
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAdjust(r.variant_id, 'EXPIRED', 1, 'Expired stock')}
                        className="rounded-xl bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700"
                      >
                        Expired
                      </button>
                      <button
                        type="button"
                        onClick={() => void updateMinThreshold(r.id, r.min_stock_threshold)}
                        className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700"
                      >
                        Min +5
                      </button>
                    </>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRowId(r.id);
                      setEditItemName(r.variant?.product?.name ?? '');
                      setEditItemPriceInr(String((r.variant?.selling_price_paise ?? 0) / 100));
                    }}
                    className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-700"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void toggleVariantAvailability(
                        r.variant_id,
                        r.variant?.is_active ?? true,
                        r.variant?.product?.legacy_listing_id,
                      )
                    }
                    className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-700"
                  >
                    {r.variant?.is_active === false ? 'Enable / Restore' : 'Disable / OOS'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteInventoryItem(r)}
                    className="rounded-xl bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}

      {tab === 'add' ? (
        <form onSubmit={handleCreateProduct} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-slate-900">Create Product &amp; Variant</h2>
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700"
            >
              <ScanBarcode className="h-3.5 w-3.5" />
              Scan Camera
            </button>
          </div>

          {/* Search Web & Load panel */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Globe className="h-3.5 w-3.5 text-emerald-600" />
              <span>Search Web &amp; Load Product Details</span>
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
                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={webSearching}
                onClick={() => void handleWebSearch()}
                className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {webSearching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                Search Web
              </button>
            </div>
            {webSearchError ? (
              <p className="text-[11px] font-medium text-amber-700">{webSearchError}</p>
            ) : null}
            {webResults.length > 0 ? (
              <div className="max-h-56 space-y-1.5 overflow-y-auto pt-1">
                {webResults.map((item, idx) => (
                  <div
                    key={`${item.barcode ?? item.name}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          className="h-9 w-9 shrink-0 rounded-lg border border-slate-100 object-contain bg-slate-50"
                        />
                      ) : (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[10px] font-bold text-slate-400">
                          IMG
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-900">{item.name}</p>
                        <p className="truncate text-[10px] text-slate-500">
                          {[item.brandName, item.packageSize, item.barcode].filter(Boolean).join(' • ') ||
                            item.source.replace(/_/g, ' ')}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => applyExternalDraft(item)}
                      className="shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                    >
                      Load
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              placeholder="Barcode (EAN-13 / UPC / Code-128)"
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
            <input
              type="text"
              required
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="SKU (e.g. MILK-500ML)"
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs uppercase"
            />
            <input
              type="text"
              required
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              placeholder="Product Name (e.g. Nandini Fresh Milk)"
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
            <select
              aria-label="Product Category"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
            >
              {Array.from(
                new Set([
                  ...MART_CATEGORIES.map((c) => c.label),
                  ...(categoriesQuery.data ?? []).map((c) => c.name),
                ]),
              ).map((catLabel) => (
                <option key={catLabel} value={catLabel}>
                  Category: {catLabel}
                </option>
              ))}
            </select>
            {launchedTowns.length > 0 ? (
              <select
                aria-label="Storefront Town"
                value={targetTownId || activeTown?.id || launchedTowns[0]?.id || ''}
                onChange={(e) => setTargetTownId(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
              >
                {launchedTowns.map((t) => (
                  <option key={t.id} value={t.id}>
                    Storefront Town: {t.name}
                  </option>
                ))}
              </select>
            ) : null}
            <input
              type="text"
              value={packageSize}
              onChange={(e) => setPackageSize(e.target.value)}
              placeholder="Package Size (e.g. 500 ml, 5 kg)"
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
            <input
              type="number"
              min="0"
              step="0.01"
              required
              value={mrpInr}
              onChange={(e) => setMrpInr(e.target.value)}
              placeholder="MRP (₹)"
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
            <input
              type="number"
              min="0"
              step="0.01"
              required
              value={priceInr}
              onChange={(e) => setPriceInr(e.target.value)}
              placeholder="Selling Price (₹)"
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
            <input
              type="number"
              min="0"
              value={initialQty}
              onChange={(e) => setInitialQty(e.target.value)}
              placeholder="Initial Stock Qty"
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
            <input
              type="date"
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={batchNumber}
              onChange={(e) => setBatchNumber(e.target.value)}
              placeholder="Batch Number"
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700">
              {imageUrl ? (
                <img src={imageUrl} alt="Product preview" className="h-6 w-6 rounded object-cover" />
              ) : (
                <ImagePlus className="h-4 w-4 text-emerald-600" />
              )}
              <span className="truncate">
                {uploadingImg ? 'Compressing & Uploading...' : imageUrl ? 'Product Image Ready (Change)' : 'Upload Product Photo (R2)'}
              </span>
              <input type="file" accept="image/*" onChange={(e) => void handleImageFile(e)} className="hidden" />
            </label>
          </div>
          <button
            type="submit"
            className="w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-700"
          >
            Save Product &amp; Stock Inward
          </button>
        </form>
      ) : null}

      {tab === 'movements' ? (
        <div className="space-y-2">
          {(movementsQuery.data ?? []).map((m) => (
            <div
              key={m.id}
              className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-3 text-xs"
            >
              <div>
                <p className="font-bold text-slate-900">
                  {m.movement_type} ({m.qty_delta > 0 ? `+${m.qty_delta}` : m.qty_delta})
                </p>
                <p className="text-[11px] text-slate-500">
                  {m.reason} • {m.previous_qty} → {m.new_qty}
                </p>
              </div>
              <span className="text-[10px] text-slate-400">
                {new Date(m.created_at).toLocaleString('en-IN')}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {tab === 'bulk' ? (
        <form onSubmit={handleBulkCsv} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-extrabold text-slate-900">Bulk CSV Product Upload</h2>
          <p className="text-[11px] text-slate-500">
            Columns: <code>name,sku,variant_name,package_size,mrp_inr,selling_inr,barcode,initial_stock</code>
          </p>
          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="w-full rounded-xl border border-slate-200 p-3 font-mono text-[11px]"
          />
          <button
            type="submit"
            className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white"
          >
            Import CSV Rows
          </button>
        </form>
      ) : null}

      <BarcodeScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(res) => void handleBarcodeDetected(res)}
      />
    </div>
  );
}
