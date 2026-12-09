import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Flame,
  Heart,
  Leaf,
  Minus,
  Plus,
  Search,
  Share2,
  Snowflake,
  Sparkles,
  Star,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { NearbyListing } from '@/entities/listing';
import {
  useCartStore,
  useSavedItemsStore,
  type CartShopMeta,
} from '@/features/cart';
import { formatPaiseToInr } from '@/shared/lib/format';
import { resolveProductImageUrl } from '@/shared/lib/productImages';

export interface ListingDetailModalProps {
  readonly item: NearbyListing | null;
  readonly townSlug: string;
  readonly shopMeta: CartShopMeta | null;
  readonly onClose: () => void;
  readonly onShopConflict: (existingShopName: string, shopMeta: CartShopMeta, item: NearbyListing) => void;
}

const PACK_MULTIPLIERS = [
  { id: 'small', label: '500 g', multiplier: 0.55, recommended: false },
  { id: 'standard', label: '1 kg', multiplier: 1, recommended: true },
  { id: 'family', label: '2 kg', multiplier: 1.9, recommended: false },
] as const;

const FREQUENTLY_BOUGHT = [
  {
    id: 'template-freq-butter',
    title: 'Amul Butter',
    unit: '100g',
    pricePaise: 5600,
    imageUrl: '/images/grocery/cat-dairy.webp',
  },
  {
    id: 'template-banana-robusta',
    title: 'Fresh Banana',
    unit: '1 Dozen',
    pricePaise: 5200,
    imageUrl: '/images/grocery/item-banana.webp',
  },
  {
    id: 'template-nandini-milk',
    title: 'Nandini Milk',
    unit: '500ml',
    pricePaise: 2700,
    imageUrl: '/images/grocery/item-milk.webp',
  },
] as const;

/**
 * Product Detail screen matching Template D:
 * White studio preview with floating controls + 15 MINS DELIVERY badge,
 * Pack Size selector, 2x2 quality trust grid, Frequently Bought Together,
 * and sticky bottom stepper + Add to Cart CTA.
 */
export function ListingDetailModal({
  item,
  townSlug,
  shopMeta,
  onClose,
  onShopConflict,
}: ListingDetailModalProps) {
  const navigate = useNavigate();
  const { addItem, setDrawerOpen } = useCartStore();
  const { isSaved, toggleSavedItem } = useSavedItemsStore();
  const [packIdx, setPackIdx] = useState(1);
  const [qty, setQty] = useState(1);

  if (!item || !shopMeta) {
    return null;
  }

  const mainImg = resolveProductImageUrl(item.title, item.category, item.image_url);
  const selectedPack = PACK_MULTIPLIERS[packIdx] ?? PACK_MULTIPLIERS[1];
  const activePricePaise = Math.max(
    100,
    Math.round((item.price_paise * selectedPack.multiplier) / 100) * 100,
  );
  const activeMrpPaise = item.mrp_paise
    ? Math.max(activePricePaise, Math.round((item.mrp_paise * selectedPack.multiplier) / 100) * 100)
    : Math.round(activePricePaise * 1.2);
  const discountPct =
    activeMrpPaise > activePricePaise
      ? Math.round(((activeMrpPaise - activePricePaise) / activeMrpPaise) * 100)
      : 0;

  const outOfStock = item.listing_type === 'PRODUCT' && item.stock_qty <= 0;
  const disabled = !item.shop_is_open || outOfStock;
  const saved = isSaved(item.id);

  const handleAddToCart = () => {
    const res = addItem(
      shopMeta,
      {
        listingId: item.id,
        title: item.title,
        listingType: item.listing_type,
        pricePaise: activePricePaise,
        unitLabel: packIdx === 1 ? item.unit_label : selectedPack.label,
        stockQty: item.stock_qty,
        imageUrl: mainImg,
      },
      qty,
    );
    if (res.status === 'shop_conflict') {
      onShopConflict(res.existingShopName, shopMeta, item);
      return;
    }
    onClose();
    setDrawerOpen(true);
  };

  const handleToggleFavorite = () => {
    toggleSavedItem({
      listingId: item.id,
      townSlug,
      shopId: item.shop_id,
      shopSlug: item.shop_slug,
      shopName: item.shop_name,
      title: item.title,
      category: item.category,
      listingType: item.listing_type,
      pricePaise: item.price_paise,
      unitLabel: item.unit_label,
      imageUrl: mainImg,
    });
  };

  const handleAddFrequent = (freq: (typeof FREQUENTLY_BOUGHT)[number]) => {
    const res = addItem(
      shopMeta,
      {
        listingId: freq.id,
        title: freq.title,
        listingType: 'PRODUCT',
        pricePaise: freq.pricePaise,
        unitLabel: freq.unit,
        stockQty: 25,
        imageUrl: freq.imageUrl,
      },
      1,
    );
    if (res.status === 'shop_conflict') {
      onShopConflict(res.existingShopName, shopMeta, item);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${item.title} details`}
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 p-0 sm:items-center sm:p-4"
    >
      <div className="flex max-h-[95dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-[#f5faf7] shadow-2xl sm:rounded-3xl">
        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto pb-4">
          {/* Pure White Showcase Header */}
          <div className="relative bg-white px-4 pt-3 pb-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={onClose}
                aria-label="Back"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-800 shadow-2xs hover:bg-slate-50"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate(`/t/${townSlug}?view=search`);
                  }}
                  aria-label="Search store"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(window.location.href)}
                  aria-label="Share product"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleToggleFavorite}
                  aria-label={saved ? 'Remove from saved' : 'Save product'}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <Heart
                    className={`h-4 w-4 ${saved ? 'fill-rose-500 text-rose-500' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>

            <div className="relative mt-2 flex flex-col items-center">
              <span className="self-start rounded-full bg-[#e6f6ec] px-2.5 py-1 text-[10px] font-extrabold text-[#144d29]">
                ⚡ 15 MINS DELIVERY
              </span>
              <img
                src={mainImg}
                alt={item.title}
                className="my-2 h-48 w-full object-contain"
              />
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span className="h-1.5 w-1.5 rounded-full bg-[#144d29]" />
                <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
                <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
                <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
              </div>
            </div>
          </div>

          <div className="space-y-3 px-4 pt-3">
            {/* Product Header Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <p className="text-[10px] font-extrabold tracking-wider text-slate-500 uppercase">
                FRESH HARVEST • DIRECT FROM LOCAL OORU FARMS
              </p>
              <h2 className="mt-1 text-lg font-extrabold leading-tight text-[#144d29]">
                {item.title}
              </h2>
              <p className="mt-0.5 text-xs font-medium text-slate-500">{item.unit_label}</p>

              <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                <span className="inline-flex items-center gap-0.5 font-extrabold text-slate-900">
                  4.7 <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                </span>
                <span>(12.4k ratings) • Bestseller •</span>
                <span className="inline-flex items-center gap-0.5">
                  <Flame className="h-3 w-3 fill-orange-500 text-orange-500" /> 2.1k ordered this week
                </span>
              </p>

              <div className="mt-2.5 flex items-center gap-2">
                <span className="text-xl font-extrabold text-slate-900">
                  {formatPaiseToInr(activePricePaise)}
                </span>
                {activeMrpPaise > activePricePaise ? (
                  <span className="text-sm text-slate-400 line-through">
                    {formatPaiseToInr(activeMrpPaise)}
                  </span>
                ) : null}
                {discountPct > 0 ? (
                  <span className="rounded-md bg-[#16a34a] px-2 py-0.5 text-[10px] font-extrabold text-white">
                    {discountPct}% OFF
                  </span>
                ) : null}
              </div>
            </div>

            {/* Select Pack Size Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              <h3 className="text-xs font-extrabold text-slate-900">Select Pack Size</h3>
              <div className="mt-2.5 grid grid-cols-3 gap-2">
                {PACK_MULTIPLIERS.map((pack, idx) => {
                  const pPrice = Math.max(
                    100,
                    Math.round((item.price_paise * pack.multiplier) / 100) * 100,
                  );
                  const selected = packIdx === idx;
                  return (
                    <button
                      key={pack.id}
                      type="button"
                      onClick={() => setPackIdx(idx)}
                      className={`relative rounded-xl border px-2.5 py-2.5 text-center transition ${
                        selected
                          ? 'border-[#16a34a] bg-[#e6f6ec]/50 shadow-2xs'
                          : 'border-slate-200 bg-white hover:border-emerald-300'
                      }`}
                    >
                      <span className="flex items-center justify-center gap-1 text-xs font-extrabold text-slate-900">
                        {idx === 1 ? item.unit_label.split(' ')[0] + ' ' + (item.unit_label.split(' ')[1] ?? '') : pack.label}
                        {' • '}
                        {formatPaiseToInr(pPrice)}
                        {selected ? (
                          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#16a34a] text-white">
                            <Check className="h-2.5 w-2.5" aria-hidden="true" />
                          </span>
                        ) : null}
                      </span>
                      {pack.recommended ? (
                        <span className="mt-1 inline-block rounded-full bg-[#dcfce7] px-2 py-0.5 text-[9px] font-bold text-[#144d29]">
                          Recommended
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2x2 Quality Pillars */}
            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
              <div className="flex items-start gap-2">
                <Leaf className="mt-0.5 h-4 w-4 shrink-0 text-[#16a34a]" aria-hidden="true" />
                <div>
                  <p className="text-xs font-extrabold text-slate-900">Farm Sourced</p>
                  <p className="text-[10px] text-slate-500">Direct from local ooru farmers</p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#16a34a]" aria-hidden="true" />
                <div>
                  <p className="text-xs font-extrabold text-slate-900">Fresh &amp; Crisp</p>
                  <p className="text-[10px] text-slate-500">Grade-A handpicked quality</p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#16a34a]" aria-hidden="true" />
                <div>
                  <p className="text-xs font-extrabold text-slate-900">Shelf Life</p>
                  <p className="text-[10px] text-slate-500">Best within 5 days</p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Snowflake className="mt-0.5 h-4 w-4 shrink-0 text-[#16a34a]" aria-hidden="true" />
                <div>
                  <p className="text-xs font-extrabold text-slate-900">Cold-Chain Stored</p>
                  <p className="text-[10px] text-slate-500">Hygienically sorted &amp; packed</p>
                </div>
              </div>
            </div>

            {/* Frequently Bought Together */}
            <div>
              <h3 className="mb-2 text-xs font-extrabold text-slate-900">
                Frequently Bought Together
              </h3>
              <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
                {FREQUENTLY_BOUGHT.map((freq) => (
                  <div
                    key={freq.id}
                    className="flex w-[190px] shrink-0 items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <img
                        src={freq.imageUrl}
                        alt={freq.title}
                        className="h-10 w-10 shrink-0 rounded-lg bg-slate-50 object-contain p-0.5"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-[11px] font-extrabold text-slate-900">
                          {freq.title}
                        </p>
                        <p className="text-[10px] text-slate-500">{freq.unit}</p>
                        <p className="text-xs font-extrabold text-slate-900">
                          {formatPaiseToInr(freq.pricePaise)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddFrequent(freq)}
                      className="shrink-0 rounded-lg border border-[#144d29] px-2 py-1 text-[10px] font-extrabold text-[#144d29] hover:bg-emerald-50"
                    >
                      ADD +
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Green Express Strip + Sticky Bottom Add CTA */}
        <div className="bg-[#16a34a] px-4 py-1.5 text-center text-[11px] font-bold text-white">
          <Zap className="mr-1 inline h-3 w-3 fill-amber-300 text-amber-300" aria-hidden="true" />
          Delivery to your ooru in <span className="font-extrabold">15 MINS</span>
        </div>
        <div className="flex items-center gap-3 bg-white px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <div className="inline-flex h-11 items-center rounded-xl border border-slate-200 bg-white px-1.5">
            <button
              type="button"
              onClick={() => setQty((q) => Math.max(1, q - 1))}
              aria-label="Decrease quantity"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="w-7 text-center text-sm font-extrabold text-slate-900">{qty}</span>
            <button
              type="button"
              onClick={() => setQty((q) => q + 1)}
              aria-label="Increase quantity"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            disabled={disabled}
            onClick={handleAddToCart}
            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#144d29] text-sm font-extrabold text-white shadow-sm transition hover:bg-[#0f3d20] disabled:opacity-50"
          >
            {outOfStock
              ? 'Out of stock'
              : !item.shop_is_open
                ? 'Store Closed'
                : `Add to Cart • ${formatPaiseToInr(activePricePaise * qty)}`}
            {!disabled ? <ArrowRight className="h-4 w-4" aria-hidden="true" /> : null}
          </button>
        </div>
      </div>
    </div>
  );
}
