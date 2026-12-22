import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  BadgeCheck,
  MapPin,
  MessageCircle,
  QrCode,
  Star,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Listing } from '@/entities/listing';
import {
  CartItemAction,
  ShopConflictModal,
  useCartStore,
  type CartShopMeta,
  type ShopConflictPrompt,
} from '@/features/cart';
import { ShopQrPosterModal } from '@/features/qr-poster';
import {
  listingRepository,
  orderRepository,
  shopRepository,
  townRepository,
} from '@/shared/config/container';
import { formatMetersToKm, formatPaiseToInr } from '@/shared/lib/format';
import { resolveProductImageUrl } from '@/shared/lib/productImages';
import { LoadingRegion, ProductGridSkeleton, Skeleton } from '@/shared/ui/Skeleton';

export function ShopDetailPage() {
  const { townSlug = '', shopSlug = '' } = useParams<{ townSlug: string; shopSlug: string }>();
  const replaceCartWithItem = useCartStore((state) => state.replaceCartWithItem);
  const [posterOpen, setPosterOpen] = useState(false);
  const [conflictPrompt, setConflictPrompt] = useState<ShopConflictPrompt | null>(null);

  const townQuery = useQuery({
    queryKey: ['towns', 'by-slug', townSlug],
    enabled: Boolean(townSlug),
    queryFn: async () => {
      const res = await townRepository.getTownBySlug(townSlug);
      if (!res.ok) {
        throw res.error;
      }
      return res.value;
    },
  });

  const town = townQuery.data ?? null;

  const shopQuery = useQuery({
    queryKey: ['shops', 'detail', town?.id, shopSlug],
    enabled: town !== null && Boolean(shopSlug),
    queryFn: async () => {
      if (!town) {
        throw new Error('Town missing');
      }
      const res = await shopRepository.getShopBySlug(town.id, shopSlug);
      if (!res.ok) {
        throw res.error;
      }
      return res.value;
    },
  });

  const shop = shopQuery.data ?? null;

  const listingsQuery = useQuery({
    queryKey: ['listings', 'shop', shop?.id],
    enabled: shop !== null,
    queryFn: async () => {
      if (!shop) {
        return [];
      }
      const res = await listingRepository.listShopListings(shop.id);
      if (!res.ok) {
        throw res.error;
      }
      return res.value;
    },
  });

  const reviewsQuery = useQuery({
    queryKey: ['reviews', 'shop', shop?.id],
    enabled: shop !== null,
    queryFn: async () => {
      if (!shop) {
        return [];
      }
      const res = await orderRepository.listShopReviews(shop.id);
      if (!res.ok) {
        return [];
      }
      return res.value;
    },
  });

  if (townQuery.isLoading || shopQuery.isLoading) {
    return (
      <LoadingRegion label="Loading store…" className="space-y-4">
        <div className="overflow-hidden rounded-2xl border border-line bg-white">
          <Skeleton className="h-40 w-full rounded-none" />
          <div className="space-y-2.5 p-4">
            <Skeleton className="h-5 w-1/2 rounded-full" />
            <Skeleton className="h-3 w-2/3 rounded-full" />
            <Skeleton className="h-3 w-1/3 rounded-full" />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="rounded-2xl border border-line bg-white p-4">
              <div className="flex gap-3">
                <Skeleton className="h-16 w-16 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-2.5 w-1/4 rounded-full" />
                  <Skeleton className="h-4 w-3/4 rounded-full" />
                  <Skeleton className="h-2.5 w-1/2 rounded-full" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </LoadingRegion>
    );
  }

  if (!town || !shop) {
    return (
      <div className="rounded-2xl border border-line bg-white p-6 text-center">
        <h1 className="text-lg font-bold text-ink">Storefront not found</h1>
        <Link
          to={town ? `/t/${town.slug}` : '/'}
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-cta px-4 py-2 text-xs font-semibold text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Town
        </Link>
      </div>
    );
  }

  const shopMeta: CartShopMeta = {
    id: shop.id,
    townId: town.id,
    name: shop.name,
    slug: shop.slug,
    minOrderPaise: shop.min_order_paise,
    deliveryFeePaise: shop.delivery_fee_paise ?? town.default_delivery_fee_paise,
    freeDeliveryAbovePaise: town.free_delivery_above_paise,
    phoneWhatsapp: shop.phone_whatsapp,
    upiId: shop.upi_id,
  };

  const toCartItemPayload = (listing: Listing) => ({
    listingId: listing.id,
    title: listing.title,
    listingType: listing.listing_type,
    pricePaise: listing.price_paise,
    unitLabel: listing.unit_label,
    stockQty: listing.stock_qty,
    imageUrl: listing.image_url ?? null,
  });

  const listings = listingsQuery.data ?? [];
  const reviews = reviewsQuery.data ?? [];

  return (
    <div className="space-y-6 pb-8">
      <Link
        to={`/t/${town.slug}`}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-brand"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to {town.name}
      </Link>

      {/* Storefront Header */}
      <section className="overflow-hidden rounded-2xl border border-line bg-white shadow-xs">
        {shop.cover_image_url ? (
          <img src={shop.cover_image_url} alt={shop.name} className="h-44 w-full object-cover" />
        ) : null}

        <div className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-extrabold text-ink sm:text-2xl">{shop.name}</h1>
                {shop.is_verified ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-tint px-2.5 py-0.5 text-xs font-semibold text-brand">
                    <BadgeCheck className="h-3.5 w-3.5" />
                    Verified
                  </span>
                ) : null}
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    shop.is_open ? 'bg-cta text-white' : 'bg-tint text-ink'
                  }`}
                >
                  {shop.is_open ? 'OPEN' : 'CLOSED'}
                </span>
              </div>

              <p className="mt-1 text-xs font-medium text-muted">
                {shop.shop_kind.replace('_', ' ')} • {shop.category}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPosterOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-2 text-xs font-semibold text-ink hover:bg-tint"
              >
                <QrCode className="h-3.5 w-3.5 text-brand" />
                QR Poster
              </button>
              <a
                href={`https://wa.me/${shop.phone_whatsapp.replace(/[^0-9]/g, '')}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-cta px-3 py-2 text-xs font-semibold text-white hover:bg-cta"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                WhatsApp
              </a>
            </div>
          </div>

          {shop.description ? (
            <p className="mt-3 text-sm text-muted">{shop.description}</p>
          ) : null}

          <div className="mt-4 flex flex-wrap gap-4 border-t border-line pt-3 text-xs text-muted">
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-brand" />
              {shop.address_line}
              {shop.landmark ? ` (${shop.landmark})` : ''}
            </span>
            <span>Radius: {formatMetersToKm(shop.delivery_radius_meters)}</span>
            <span>
              Min order:{' '}
              {shop.min_order_paise === 0 ? 'None' : formatPaiseToInr(shop.min_order_paise)}
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-ink">
              <Star className="h-3.5 w-3.5 fill-gold text-gold" />
              {shop.review_count > 0
                ? `${shop.avg_rating.toFixed(1)} (${shop.review_count} reviews)`
                : 'No reviews yet'}
            </span>
          </div>
        </div>
      </section>

      {/* Catalogue */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-ink">
          Catalogue {listingsQuery.isLoading ? '' : `(${listings.length})`}
        </h2>

        {listingsQuery.isLoading ? (
          <ProductGridSkeleton
            label="Loading catalogue…"
            count={4}
            className="grid gap-3 sm:grid-cols-2"
          />
        ) : listings.length === 0 ? (
          <p className="rounded-2xl border border-line bg-white p-6 text-center text-xs text-muted">
            No active items listed in this shop yet.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-4">
            {listings.map((item) => {
              const outOfStock = item.listing_type === 'PRODUCT' && item.stock_qty <= 0;
              return (
                <div
                  key={item.id}
                  className="flex flex-col justify-between rounded-2xl border border-line bg-white p-4 shadow-xs"
                >
                  <div className="flex gap-3">
                    <img
                      src={resolveProductImageUrl(item.title, item.category, item.image_url)}
                      alt={item.title}
                      loading="lazy"
                      className="h-16 w-16 shrink-0 rounded-xl border border-line object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <span className="rounded bg-tint px-1.5 py-0.5 text-[10px] font-bold text-muted">
                        {item.listing_type}
                      </span>
                      <h3 className="mt-1 text-sm font-bold text-ink">{item.title}</h3>
                      {item.description ? (
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted">
                          {item.description}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
                    <div>
                      <span className="text-sm font-extrabold text-ink">
                        {formatPaiseToInr(item.price_paise)}
                      </span>{' '}
                      <span className="text-xs text-muted">/ {item.unit_label}</span>
                    </div>
                    {!shop.is_open || outOfStock ? (
                      <span className="rounded-xl bg-tint px-3 py-1.5 text-xs font-semibold text-muted">
                        {!shop.is_open ? 'Closed' : 'Out of Stock'}
                      </span>
                    ) : (
                      <CartItemAction
                        shop={shopMeta}
                        item={toCartItemPayload(item)}
                        disabled={!shop.is_open || outOfStock}
                        onShopConflict={(existingShopName) =>
                          setConflictPrompt({
                            existingShopName,
                            pendingShop: shopMeta,
                            pendingItem: toCartItemPayload(item),
                          })
                        }
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <ShopConflictModal
        prompt={conflictPrompt}
        onCancel={() => setConflictPrompt(null)}
        onReplace={(prompt) => {
          replaceCartWithItem(prompt.pendingShop, prompt.pendingItem);
          setConflictPrompt(null);
        }}
      />

      {/* Customer Reviews */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-ink">
          Verified Customer Reviews ({reviews.length})
        </h2>
        {reviews.length === 0 ? (
          <p className="rounded-2xl border border-line bg-white p-5 text-xs text-muted">
            Customers can leave a review from My Orders once their order is delivered.
          </p>
        ) : (
          <div className="space-y-2.5 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
            {reviews.map((review) => (
              <div
                key={review.id}
                className="rounded-2xl border border-line bg-white p-4 text-xs"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        className={`h-3.5 w-3.5 ${
                          star <= review.rating
                            ? 'fill-gold text-gold'
                            : 'text-muted/40'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-[11px] text-muted/60">
                    {new Date(review.created_at).toLocaleDateString()}
                  </span>
                </div>
                {review.comment ? (
                  <p className="mt-2 text-ink">{review.comment}</p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      <ShopQrPosterModal
        isOpen={posterOpen}
        onClose={() => setPosterOpen(false)}
        shopName={shop.name}
        townName={town.name}
        townSlug={town.slug}
        shopSlug={shop.slug}
      />
    </div>
  );
}
