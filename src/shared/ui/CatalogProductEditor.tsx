import { ImagePlus } from 'lucide-react';
import { useId, useState, type ChangeEvent } from 'react';
import { removePlainBackground } from '@/shared/lib/removePlainBackground';
import { storageProvider } from '@/shared/config/container';
import { BTN_CANCEL, BTN_SUBMIT } from './buttonStyles';
import {
  BARCODE_FORMATS,
  PACK_UNITS,
  buildSuggestedSku,
  formatPackageSize,
  parsePackageSize,
  type BarcodeFormat,
  type CatalogBrandOption,
  type CatalogCategoryOption,
  type CatalogProductDraft,
} from '@/shared/lib/catalogForm';
import { resolveProductImageUrl } from '@/shared/lib/productImages';

export interface CatalogProductEditorProps {
  readonly draft: CatalogProductDraft;
  readonly onChange: (next: CatalogProductDraft) => void;
  readonly categories: readonly CatalogCategoryOption[];
  readonly brands?: readonly CatalogBrandOption[];
  readonly existingSkus?: ReadonlySet<string>;
  readonly showStockTargets?: boolean;
  readonly saving?: boolean;
  readonly onSave: () => void;
  readonly onCancel: () => void;
}

export function CatalogProductEditor({
  draft,
  onChange,
  categories,
  brands,
  existingSkus,
  showStockTargets = false,
  saving = false,
  onSave,
  onCancel,
}: CatalogProductEditorProps) {
  const uid = useId();
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const mrpNum = Number(draft.mrpInr);
  const sellingNum = Number(draft.sellingPriceInr);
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

  const formattedPack = formatPackageSize(draft.packQty, draft.packUnit);
  const selectedCategoryName =
    categories.find((c) => c.id === draft.categoryId)?.name ?? 'General';
  const previewSrc = resolveProductImageUrl(draft.name, selectedCategoryName, draft.imageUrl);

  const handleUploadPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setUploading(true);
    const res = await storageProvider.uploadCompressedImage(await removePlainBackground(file), 'catalog');
    setUploading(false);
    if (!res.ok) {
      setUploadError(res.error.message);
      return;
    }
    onChange({ ...draft, imageUrl: res.value.publicUrl });
  };

  const handlePackQtyInput = (next: string) => {
    const parsed = parsePackageSize(next, '');
    if (parsed.unit) {
      onChange({ ...draft, packQty: parsed.qty, packUnit: parsed.unit });
      return;
    }
    onChange({ ...draft, packQty: next });
  };

  const fillSuggestedSku = () => {
    const suggested = buildSuggestedSku({
      name: draft.name,
      packSize: formattedPack,
      variant: draft.variantName,
      barcode: draft.barcode,
      existingSkus,
    });
    if (suggested) {
      onChange({ ...draft, sku: suggested });
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-brand/30 bg-bg/60 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <span className="text-[11px] font-extrabold uppercase tracking-wide text-brand">
          Edit Product &amp; Variant Details
        </span>
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-ink">
          <input
            type="checkbox"
            checked={draft.isActive}
            onChange={(e) => onChange({ ...draft, isActive: e.target.checked })}
            className="h-3.5 w-3.5 accent-brand"
          />
          Active &amp; Live on Storefront
        </label>
      </div>

      {/* Photo & Basic Info */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor={`${uid}-name`} className="block text-[11px] font-bold text-ink">
            Product Name <span className="text-error">*</span>
          </label>
          <input
            id={`${uid}-name`}
            type="text"
            value={draft.name}
            onChange={(e) => onChange({ ...draft, name: e.target.value })}
            placeholder="Product name"
            className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs focus:border-brand focus:outline-none"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor={`${uid}-category`} className="block text-[11px] font-bold text-ink">
            Category <span className="text-error">*</span>
          </label>
          <select
            id={`${uid}-category`}
            value={draft.categoryId}
            onChange={(e) => onChange({ ...draft, categoryId: e.target.value })}
            className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs font-semibold text-ink focus:border-brand focus:outline-none"
          >
            <option value="">Uncategorised (Select category)</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.is_active === false ? `${c.name} (Disabled)` : c.name}
              </option>
            ))}
          </select>
        </div>

        {brands ? (
          <div className="space-y-1">
            <label htmlFor={`${uid}-brand`} className="block text-[11px] font-bold text-ink">
              Brand
            </label>
            <select
              id={`${uid}-brand`}
              value={draft.brandId}
              onChange={(e) => onChange({ ...draft, brandId: e.target.value })}
              className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
            >
              <option value="">No brand</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className={`space-y-1 ${brands ? '' : 'sm:col-span-2'}`}>
          <label htmlFor={`${uid}-desc`} className="block text-[11px] font-bold text-ink">
            Description
          </label>
          <textarea
            id={`${uid}-desc`}
            rows={2}
            value={draft.description}
            onChange={(e) => onChange({ ...draft, description: e.target.value })}
            placeholder="Product description, highlights, or origin"
            className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs focus:border-brand focus:outline-none"
          />
        </div>
      </div>

      {/* Photo */}
      <div className="space-y-1.5 rounded-lg border border-line bg-white p-2.5">
        <span className="block text-[11px] font-bold text-ink">Product Photo</span>
        <div className="flex flex-wrap items-center gap-2">
          <img
            src={previewSrc}
            alt={draft.name || 'Product preview'}
            className="h-10 w-10 shrink-0 rounded-lg border border-line object-cover"
          />
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-line bg-bg px-2.5 py-1.5 text-[11px] font-semibold text-ink hover:border-brand">
            <ImagePlus className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            <span>{uploading ? 'Uploading...' : 'Upload Photo'}</span>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => void handleUploadPhoto(e)}
              className="hidden"
            />
          </label>
          <input
            type="url"
            aria-label="Product image URL"
            value={draft.imageUrl ?? ''}
            onChange={(e) => onChange({ ...draft, imageUrl: e.target.value || null })}
            placeholder="Or paste image URL (optional)"
            className="min-w-44 flex-1 rounded-lg border border-line px-2.5 py-1.5 text-xs focus:border-brand focus:outline-none"
          />
          {draft.imageUrl ? (
            <button
              type="button"
              onClick={() => onChange({ ...draft, imageUrl: null })}
              className="rounded-lg border border-line px-2 py-1.5 text-[11px] font-bold text-error"
            >
              Remove
            </button>
          ) : null}
        </div>
        {uploadError ? <p className="text-[11px] text-error">{uploadError}</p> : null}
      </div>

      {/* Pack, Variant, SKU & Barcode */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={`${uid}-pack-qty`} className="block text-[11px] font-bold text-ink">
              Pack Size &amp; Unit
            </label>
            <span className="rounded-full bg-tint px-2 py-0.5 text-[10px] font-bold text-brand">
              Shows as: {formattedPack}
            </span>
          </div>
          <div className="flex gap-1.5">
            <input
              id={`${uid}-pack-qty`}
              type="text"
              inputMode="decimal"
              value={draft.packQty}
              onChange={(e) => handlePackQtyInput(e.target.value)}
              placeholder="e.g. 500"
              className="min-w-0 flex-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs focus:border-brand focus:outline-none"
            />
            <select
              id={`${uid}-pack-unit`}
              aria-label="Edit Pack Unit"
              value={draft.packUnit}
              onChange={(e) => onChange({ ...draft, packUnit: e.target.value })}
              className="w-32 shrink-0 rounded-lg border border-line bg-white px-2 py-1.5 text-xs font-semibold text-ink focus:border-brand focus:outline-none"
            >
              {PACK_UNITS.map((u) => (
                <option key={u.value} value={u.value}>
                  {u.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor={`${uid}-variant`} className="block text-[11px] font-bold text-ink">
            Variant Label
          </label>
          <input
            id={`${uid}-variant`}
            type="text"
            value={draft.variantName}
            onChange={(e) => onChange({ ...draft, variantName: e.target.value })}
            placeholder="e.g. Standard, Full Cream"
            className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs focus:border-brand focus:outline-none"
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={`${uid}-sku`} className="block text-[11px] font-bold text-ink">
              Item Code (SKU)
            </label>
            <button
              type="button"
              onClick={fillSuggestedSku}
              className="text-[11px] font-bold text-brand hover:underline"
            >
              Auto-fill
            </button>
          </div>
          <input
            id={`${uid}-sku`}
            type="text"
            value={draft.sku}
            onChange={(e) => onChange({ ...draft, sku: e.target.value })}
            placeholder="SKU"
            className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs uppercase focus:border-brand focus:outline-none"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor={`${uid}-barcode`} className="block text-[11px] font-bold text-ink">
            Barcode &amp; Format
          </label>
          <div className="flex gap-1.5">
            <input
              id={`${uid}-barcode`}
              type="text"
              value={draft.barcode}
              onChange={(e) => onChange({ ...draft, barcode: e.target.value })}
              placeholder="Barcode (EAN / UPC)"
              className="min-w-0 flex-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs focus:border-brand focus:outline-none"
            />
            <select
              aria-label="Edit Barcode Format"
              value={draft.barcodeFormat}
              onChange={(e) =>
                onChange({ ...draft, barcodeFormat: e.target.value as BarcodeFormat })
              }
              className="w-24 shrink-0 rounded-lg border border-line bg-white px-2 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
            >
              {BARCODE_FORMATS.map((fmt) => (
                <option key={fmt} value={fmt}>
                  {fmt}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Pricing, Tax & Stock Thresholds */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <div className="space-y-1">
          <label htmlFor={`${uid}-mrp`} className="block text-[11px] font-bold text-ink">
            MRP (₹)
          </label>
          <input
            id={`${uid}-mrp`}
            type="number"
            min="0"
            step="0.01"
            value={draft.mrpInr}
            onChange={(e) => onChange({ ...draft, mrpInr: e.target.value })}
            className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs focus:border-brand focus:outline-none"
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-1">
            <label htmlFor={`${uid}-price`} className="block text-[11px] font-bold text-ink">
              Selling Price (₹) <span className="text-error">*</span>
            </label>
            {hasInvalidPrice ? (
              <span className="text-[10px] font-bold text-error">Exceeds MRP</span>
            ) : discountPct !== null ? (
              <span className="text-[10px] font-bold text-brand">
                {discountPct > 0 ? `${discountPct}% off` : 'At MRP'}
              </span>
            ) : null}
          </div>
          <input
            id={`${uid}-price`}
            type="number"
            min="0"
            step="0.01"
            value={draft.sellingPriceInr}
            onChange={(e) => onChange({ ...draft, sellingPriceInr: e.target.value })}
            className={`w-full rounded-lg border px-2.5 py-1.5 text-xs focus:outline-none ${
              hasInvalidPrice ? 'border-error bg-error-bg/40 text-error' : 'border-line bg-white focus:border-brand'
            }`}
          />
        </div>

        <div className="space-y-1">
          <label htmlFor={`${uid}-gst`} className="block text-[11px] font-bold text-ink">
            GST Tax (%)
          </label>
          <input
            id={`${uid}-gst`}
            type="number"
            min="0"
            max="28"
            step="0.5"
            value={draft.taxPct}
            onChange={(e) => onChange({ ...draft, taxPct: e.target.value })}
            placeholder="0, 5, 12, 18"
            className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs focus:border-brand focus:outline-none"
          />
        </div>

        {showStockTargets ? (
          <>
            <div className="space-y-1">
              <label htmlFor={`${uid}-min-stock`} className="block text-[11px] font-bold text-ink">
                Low-Stock Alert Qty
              </label>
              <input
                id={`${uid}-min-stock`}
                type="number"
                min="0"
                step="1"
                value={draft.minStockThreshold}
                onChange={(e) => onChange({ ...draft, minStockThreshold: e.target.value })}
                className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs focus:border-brand focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor={`${uid}-target-stock`} className="block text-[11px] font-bold text-ink">
                Target Stock Level
              </label>
              <input
                id={`${uid}-target-stock`}
                type="number"
                min="0"
                step="1"
                value={draft.targetStockLevel}
                onChange={(e) => onChange({ ...draft, targetStockLevel: e.target.value })}
                className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs focus:border-brand focus:outline-none"
              />
            </div>
          </>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          disabled={saving || hasInvalidPrice}
          onClick={onSave}
          className={`rounded-lg px-3.5 py-1.5 text-[11px] font-bold transition ${BTN_SUBMIT}`}
        >
          {saving ? 'Saving...' : 'Save'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className={`rounded-lg px-3 py-1.5 text-[11px] font-bold transition ${BTN_CANCEL}`}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
