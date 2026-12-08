import { ArrowLeft, Heart, Info, ShoppingBag } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { NearbyListing } from '@/entities/listing';
import {
  CartItemAction,
  useCartStore,
  useSavedItemsStore,
  type CartShopMeta,
} from '@/features/cart';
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
 * Mobile-native Details sheet faithfully matching the Details screen design:
 * Details header with Favorite + Back button, clean showcase box + discount pill,
 * 4 pastel gallery thumbnails, Store subtitle + soft mint price pill,
 * 4-column specs row, Description, and sticky Buy Now + green price basket CTA.
 */
export function ListingDetailModal({
  item,
  townSlug,
  shopMeta,
  onClose,
  onShopConflict,
}: ListingDetailModalProps) {
  const { items: cartItems, shop: cartShop, addItem, setDrawerOpen } = useCartStore();
  const { isSaved, toggleSavedItem } = useSavedItemsStore();
  const [selectedThumbIdx, setSelectedThumbIdx] = useState(0);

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
  const activePreviewImg = galleryThumbs[selectedThumbIdx] ?? mainImg;

  const discountPct =
    item.mrp_paise && item.mrp_paise > item.price_paise
      ? Math.round(((item.mrp_paise - item.price_paise) / item.mrp_paise) * 100)
      : 0;

  const outOfStock = item.listing_type === 'PRODUCT' && item.stock_qty <= 0;
  const disabled = !item.shop_is_open || outOfStock;
  const saved = isSaved(item.id);
  const inCartItem =
    cartShop?.id === shopMeta.id
      ? cartItems.find((ci) => ci.listingId === item.id)
      : undefined;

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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${item.title} details`}
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 sm:items-center sm:p-4"
    >
      <div className="flex max-h-[95dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        {/* Header: Details + Favorite Heart + Back Arrow */}
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <h2 className="text-xl font-extrabold text-slate-900">Details</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleFavorite}
              aria-label={saved ? 'Remove from saved' : 'Save item'}
              className={`flex h-9 w-9 items-center justify-center rounded-full transition ${
                saved
                  ? 'bg-rose-50 text-rose-600'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <Heart className={`h-4 w-4 ${saved ? 'fill-rose-500' : ''}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close product details"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 pb-5">
          {/* Showcase Image Box with Mint Discount Pill */}
          <div className="relative overflow-hidden rounded-3xl border border-slate-100 bg-slate-50/60 p-3">
            <img
              src={activePreviewImg}
              alt={item.title}
              className="h-52 w-full rounded-2xl object-cover"
            />
            {discountPct > 0 ? (
              <span className="absolute top-4 right-4 rounded-full bg-emerald-50 px-3 py-1 text-xs font-extrabold text-emerald-700 shadow-2xs">
                {discountPct}% Off
              </span>
            ) : null}
          </div>

          {/* 4 Pastel Square Thumbnails */}
          <div className="grid grid-cols-4 gap-2.5">
            {galleryThumbs.map((src, idx) => (
              <button
                key={`${src}-${idx}`}
                type="button"
                onClick={() => setSelectedThumbIdx(idx)}
                className={`aspect-square overflow-hidden rounded-2xl p-1 transition ${
                  idx === selectedThumbIdx
                    ? 'border-2 border-emerald-600 bg-white'
                    : `border border-transparent ${CARD_PASTEL_TINTS[(idx + 1) % CARD_PASTEL_TINTS.length]}`
                }`}
              >
                <img
                  src={src}
                  alt=""
                  className="h-full w-full rounded-xl object-cover"
                />
              </button>
            ))}
          </div>

          {/* Title + Shop Subtitle + Mint Price Pill */}
          <div className="flex items-start justify-between gap-3 pt-1">
            <div className="min-w-0 flex-1">
              <h3 className="text-lg font-extrabold leading-snug text-slate-900">
                {item.title}
              </h3>
              <Link
                to={`/t/${townSlug}/shop/${item.shop_slug}`}
                onClick={onClose}
                className="mt-0.5 block truncate text-xs font-medium text-slate-500 hover:text-emerald-700"
              >
                {item.shop_name}
              </Link>
            </div>

            <div className="shrink-0 rounded-full bg-emerald-50 px-4 py-1.5 text-center">
              <span className="text-base font-extrabold text-emerald-700">
                {formatPaiseToInr(item.price_paise)}
              </span>
            </div>
          </div>

          {/* 4-Column Specs Row */}
          <div className="grid grid-cols-4 items-center gap-2 border-y border-slate-100 py-3">
            <div>
              <p className="text-[11px] font-medium text-slate-400">Delivery</p>
              <p className="mt-0.5 text-xs font-extrabold text-slate-900">25 min</p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-400">Pack Size</p>
              <p className="mt-0.5 truncate text-xs font-extrabold text-slate-900">
                {item.unit_label}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-400">Stock</p>
              <p className="mt-0.5 text-xs font-extrabold text-slate-900">
                {item.listing_type === 'SERVICE'
                  ? `${item.service_duration_mins ?? 45} min`
                  : item.stock_qty > 0
                    ? `${item.stock_qty} left`
                    : 'Out'}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-400">Type</p>
              <div className="mt-0.5 flex items-center gap-1 text-xs font-extrabold text-slate-900">
                <span>{item.listing_type === 'SERVICE' ? 'Visit' : 'Fresh'}</span>
                <Info className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              </div>
            </div>
          </div>

          {/* Description */}
          <div>
            <h4 className="text-sm font-extrabold text-slate-900">Description</h4>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              {item.description ||
                `Locally sourced ${item.category.toLowerCase()} fulfilled directly by ${item.shop_name} with in-store MRP pricing and fast local delivery.`}
            </p>
          </div>
        </div>

        {/* Sticky Footer Bar: Buy Now + Full Emerald Price Basket Pill / Stepper */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-white px-5 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
          <button
            type="button"
            disabled={disabled}
            onClick={handleBuyNow}
            className="flex-1 rounded-full bg-slate-100 py-3 text-sm font-extrabold text-slate-900 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {!item.shop_is_open ? 'Shop Closed' : outOfStock ? 'Out of Stock' : 'Buy Now'}
          </button>

          {inCartItem ? (
            <CartItemAction
              shop={shopMeta}
              item={cartPayload}
              disabled={disabled}
              onShopConflict={(existingShopName) =>
                onShopConflict(existingShopName, shopMeta, item)
              }
            />
          ) : (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                const res = addItem(shopMeta, cartPayload, 1);
                if (res.status === 'shop_conflict') {
                  onShopConflict(res.existingShopName, shopMeta, item);
                }
              }}
              className="inline-flex min-w-[140px] items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-extrabold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              <span>{formatPaiseToInr(item.price_paise)}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
