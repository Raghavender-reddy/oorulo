import { ChevronLeft, Info, ShoppingBag, ShoppingCart, Store } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { NearbyListing } from '@/entities/listing';
import { CartItemAction, useCartStore, type CartShopMeta } from '@/features/cart';
import { formatPaiseToInr } from '@/shared/lib/format';
import { CARD_PASTEL_TINTS, resolveProductImageUrl } from '@/shared/lib/productImages';

export interface ListingDetailModalProps {
  readonly item: NearbyListing | null;
  readonly townSlug: string;
  readonly shopMeta: CartShopMeta | null;
  readonly onClose: () => void;
  readonly onShopConflict: (existingShopName: string, shopMeta: CartShopMeta, item: NearbyListing) => void;
}

/**
 * Mobile-native Product Details sheet matching the Details screen design:
 * showcase image with discount tag, thumbnail strip, emerald price pill,
 * spec metrics row, description, and Buy Now / basket controls.
 */
export function ListingDetailModal({
  item,
  townSlug,
  shopMeta,
  onClose,
  onShopConflict,
}: ListingDetailModalProps) {
  const { addItem, setDrawerOpen } = useCartStore();

  if (!item || !shopMeta) {
    return null;
  }

  const mainImg = resolveProductImageUrl(item.title, item.category, item.image_url);
  const galleryThumbs = [
    mainImg,
    '/images/grocery/fresh-vegetables.webp',
    '/images/grocery/rice-sona.webp',
    '/images/grocery/cooking-oil.webp',
  ];

  const discountPct =
    item.mrp_paise && item.mrp_paise > item.price_paise
      ? Math.round(((item.mrp_paise - item.price_paise) / item.mrp_paise) * 100)
      : 0;

  const outOfStock = item.listing_type === 'PRODUCT' && item.stock_qty <= 0;
  const disabled = !item.shop_is_open || outOfStock;

  const cartPayload = {
    listingId: item.id,
    title: item.title,
    listingType: item.listing_type,
    pricePaise: item.price_paise,
    unitLabel: item.unit_label,
    stockQty: item.stock_qty,
    imageUrl: mainImg,
  };

  const handleBuyNow = () => {
    const res = addItem(shopMeta, cartPayload, 1);
    if (res.status === 'shop_conflict') {
      onShopConflict(res.existingShopName, shopMeta, item);
      return;
    }
    onClose();
    setDrawerOpen(true);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${item.title} details`}
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 sm:items-center sm:p-4"
    >
      <div className="flex max-h-[94dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        {/* Top Bar matching Details screen */}
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <h2 className="text-lg font-extrabold text-slate-900">Details</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product details"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 pb-5">
          {/* Showcase Image Card with Discount Badge */}
          <div className="relative overflow-hidden rounded-2xl border border-emerald-100 bg-gradient-to-b from-white to-emerald-50/40 p-2">
            <img
              src={mainImg}
              alt={item.title}
              className="h-52 w-full rounded-xl object-cover"
            />
            {discountPct > 0 ? (
              <span className="absolute top-4 right-4 rounded-full bg-white/95 px-2.5 py-1 text-xs font-extrabold text-emerald-700 shadow-xs">
                {discountPct}% Off
              </span>
            ) : null}
          </div>

          {/* Thumbnail Strip */}
          <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-0.5">
            {galleryThumbs.map((src, idx) => (
              <div
                key={`${src}-${idx}`}
                className={`h-13 w-13 shrink-0 overflow-hidden rounded-xl border p-1 ${
                  idx === 0 ? 'border-emerald-500 ring-1 ring-emerald-500' : 'border-slate-200'
                } ${CARD_PASTEL_TINTS[idx % CARD_PASTEL_TINTS.length]}`}
              >
                <img
                  src={src}
                  alt=""
                  className="h-full w-full rounded-lg object-cover"
                />
              </div>
            ))}
          </div>

          {/* Title + Shop + Emerald Price Pill */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h3 className="text-lg font-extrabold leading-snug text-slate-900">
                {item.title}
              </h3>
              <Link
                to={`/t/${townSlug}/shop/${item.shop_slug}`}
                onClick={onClose}
                className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
              >
                <Store className="h-3.5 w-3.5" aria-hidden="true" />
                {item.shop_name}
              </Link>
            </div>

            <div className="shrink-0 rounded-full bg-emerald-50 px-3.5 py-1.5 text-right">
              <span className="text-sm font-extrabold text-emerald-700">
                {formatPaiseToInr(item.price_paise)}
              </span>
              {item.mrp_paise && item.mrp_paise > item.price_paise ? (
                <p className="text-[10px] text-slate-400 line-through">
                  {formatPaiseToInr(item.mrp_paise)}
                </p>
              ) : null}
            </div>
          </div>

          {/* 4-metric Specs Row matching Details UI */}
          <div className="grid grid-cols-4 items-center gap-2 rounded-2xl border border-slate-100 bg-slate-50/70 p-3 text-center">
            <div>
              <p className="text-[10px] font-medium text-slate-500">Pack Size</p>
              <p className="mt-0.5 truncate text-xs font-bold text-slate-900">{item.unit_label}</p>
            </div>
            <div>
              <p className="text-[10px] font-medium text-slate-500">Availability</p>
              <p className="mt-0.5 text-xs font-bold text-slate-900">
                {item.listing_type === 'SERVICE'
                  ? `${item.service_duration_mins ?? 45} min`
                  : item.stock_qty > 0
                    ? `${item.stock_qty} left`
                    : 'Out'}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-medium text-slate-500">Distance</p>
              <p className="mt-0.5 text-xs font-bold text-slate-900">{item.distance_km} km</p>
            </div>
            <div className="flex flex-col items-center">
              <p className="text-[10px] font-medium text-slate-500">Savings</p>
              <div className="mt-0.5 inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                {discountPct > 0 ? `${discountPct}%` : 'Direct'}
                <Info className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              </div>
            </div>
          </div>

          {/* Description */}
          <div>
            <h4 className="text-sm font-bold text-slate-900">Description</h4>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              {item.description ||
                `Fresh ${item.category.toLowerCase()} fulfilled directly by ${item.shop_name} with transparent in-store pricing and fast neighbourhood delivery.`}
            </p>
          </div>
        </div>

        {/* Sticky Footer Bar: Buy Now + Green Cart / Stepper */}
        <div className="flex items-center gap-3 border-t border-slate-100 bg-white px-5 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
          <button
            type="button"
            disabled={disabled}
            onClick={handleBuyNow}
            className="flex-1 rounded-full bg-slate-100 py-3 text-sm font-bold text-slate-900 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {!item.shop_is_open ? 'Shop Closed' : outOfStock ? 'Out of Stock' : 'Buy Now'}
          </button>

          {!disabled ? (
            <CartItemAction
              shop={shopMeta}
              item={cartPayload}
              onShopConflict={(existingShopName) =>
                onShopConflict(existingShopName, shopMeta, item)
              }
            />
          ) : (
            <span className="inline-flex h-10 w-14 items-center justify-center rounded-full bg-slate-200 text-slate-400">
              {item.listing_type === 'SERVICE' ? (
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ShoppingCart className="h-4 w-4" aria-hidden="true" />
              )}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
