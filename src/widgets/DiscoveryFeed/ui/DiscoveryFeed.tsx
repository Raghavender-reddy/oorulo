import { useQuery } from '@tanstack/react-query';
import {
  BadgeCheck,
  Clock,
  Map as MapIcon,
  MapPin,
  Plus,
  Search,
  ShoppingBag,
  Star,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { ListingType, NearbyListing } from '@/entities/listing';
import type { Town } from '@/entities/town';
import { useCartStore, type CartShopMeta } from '@/features/cart';
import { MapViewModal } from '@/features/geo-map';
import { useTownContext } from '@/features/town-discovery';
import {
  analyticsTracker,
  listingRepository,
  shopRepository,
} from '@/shared/config/container';
import { formatMetersToKm, formatPaiseToInr } from '@/shared/lib/format';

export interface DiscoveryFeedProps {
  readonly town: Town;
  readonly selectedCategory: string;
  readonly onSelectCategory: (category: string) => void;
}

const RADIUS_OPTIONS = [2000, 5000, 10000, 15000] as const;

export function DiscoveryFeed({
  town,
  selectedCategory,
  onSelectCategory,
}: DiscoveryFeedProps) {
  const { userCoords } = useTownContext();
  const { addItem, replaceCartWithItem, setDrawerOpen } = useCartStore();

  const [searchInput, setSearchInput] = useState('');
  const [listingTypeFilter, setListingTypeFilter] = useState<'ALL' | ListingType>('ALL');
  const [radiusMeters, setRadiusMeters] = useState<number>(10000);
  const [mapOpen, setMapOpen] = useState(false);
  const [conflictPrompt, setConflictPrompt] = useState<{
    readonly existingShopName: string;
    readonly nextShop: CartShopMeta;
    readonly item: NearbyListing;
  } | null>(null);

  const listingsQuery = useQuery({
    queryKey: [
      'listings',
      'nearby',
      town.id,
      userCoords?.lat,
      userCoords?.lng,
      radiusMeters,
      listingTypeFilter,
      selectedCategory,
      searchInput.trim(),
    ],
    staleTime: 1000 * 30,
    queryFn: async () => {
      const res = await listingRepository.getNearbyListings({
        townId: town.id,
        lat: userCoords?.lat,
        lng: userCoords?.lng,
        radiusMeters,
        listingType: listingTypeFilter === 'ALL' ? undefined : listingTypeFilter,
        category: selectedCategory === 'All' ? undefined : selectedCategory,
        search: searchInput.trim() || undefined,
        limit: 40,
      });
      if (!res.ok) {
        throw res.error;
      }
      return res.value;
    },
  });

  const shopsQuery = useQuery({
    queryKey: ['shops', 'nearby', town.id, userCoords?.lat, userCoords?.lng, radiusMeters],
    staleTime: 1000 * 60,
    queryFn: async () => {
      const res = await shopRepository.getNearbyShops({
        townId: town.id,
        lat: userCoords?.lat,
        lng: userCoords?.lng,
        radiusMeters,
      });
      if (!res.ok) {
        throw res.error;
      }
      return res.value;
    },
  });

  const handleAddToCart = (item: NearbyListing) => {
    const shopMeta: CartShopMeta = {
      id: item.shop_id,
      townId: item.town_id,
      name: item.shop_name,
      slug: item.shop_slug,
      minOrderPaise: item.shop_min_order_paise,
      deliveryFeePaise: item.shop_delivery_fee_paise,
      freeDeliveryAbovePaise: town.free_delivery_above_paise,
      phoneWhatsapp: item.shop_phone_whatsapp,
      upiId: item.shop_upi_id,
    };

    const outcome = addItem(shopMeta, {
      listingId: item.id,
      title: item.title,
      listingType: item.listing_type,
      pricePaise: item.price_paise,
      unitLabel: item.unit_label,
      stockQty: item.stock_qty,
      imageUrl: item.image_url ?? null,
    });

    if (outcome.status === 'shop_conflict') {
      setConflictPrompt({
        existingShopName: outcome.existingShopName,
        nextShop: shopMeta,
        item,
      });
      return;
    }

    if (outcome.status === 'added') {
      void analyticsTracker.track('add_to_cart', {
        townId: town.id,
        entityId: item.id,
        metadata: { listing_type: item.listing_type },
      });
      setDrawerOpen(true);
    }
  };

  const categories = ['All', ...town.enabled_categories];
  const listings = listingsQuery.data?.items ?? [];
  const shops = shopsQuery.data ?? [];

  return (
    <div className="space-y-5">
      {/* Search, Radius & Map Controls */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={`Search rice, medicines, electrician in ${town.name}...`}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-3 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Filter radius"
              value={radiusMeters}
              onChange={(e) => setRadiusMeters(Number(e.target.value))}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 focus:border-emerald-600 focus:outline-none"
            >
              {RADIUS_OPTIONS.map((radius) => (
                <option key={radius} value={radius}>
                  Within {formatMetersToKm(radius)}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setMapOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-900 hover:border-emerald-400 hover:text-emerald-700"
            >
              <MapIcon className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              Map View
            </button>
          </div>
        </div>

        {/* Listing Type Tabs */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {(['ALL', 'PRODUCT', 'SERVICE'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setListingTypeFilter(tab)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  listingTypeFilter === tab
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab === 'ALL' ? 'All' : tab === 'PRODUCT' ? 'Products' : 'Services'}
              </button>
            ))}
          </div>

          <span className="text-xs font-medium text-slate-500">
            {shops.length} shop{shops.length === 1 ? '' : 's'} • {listings.length} item
            {listings.length === 1 ? '' : 's'}
          </span>
        </div>

        {/* Category Filter Pills */}
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {categories.map((category) => {
            const active = selectedCategory === category;
            return (
              <button
                key={category}
                type="button"
                onClick={() => onSelectCategory(category)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-emerald-600 text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:border-emerald-300'
                }`}
              >
                {category}
              </button>
            );
          })}
        </div>
      </div>

      {/* Nearby Shops Strip */}
      {shops.length > 0 ? (
        <section className="space-y-2.5">
          <h2 className="text-sm font-bold text-slate-900">Nearby Stores &amp; Technicians</h2>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {shops.map((shop) => (
              <Link
                key={shop.id}
                to={`/t/${town.slug}/shop/${shop.slug}`}
                className="w-64 shrink-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-emerald-500"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <h3 className="truncate text-sm font-bold text-slate-900">{shop.name}</h3>
                      {shop.is_verified ? (
                        <BadgeCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                      ) : null}
                    </div>
                    <p className="text-[11px] font-medium text-slate-500">{shop.category}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      shop.is_open
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {shop.is_open ? 'OPEN' : 'CLOSED'}
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-between text-[11px] text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3 text-emerald-600" />
                    {shop.distance_km ?? 0} km
                  </span>
                  {shop.review_count > 0 ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                      {shop.avg_rating.toFixed(1)} ({shop.review_count})
                    </span>
                  ) : (
                    <span>New</span>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* Nearby Products & Services Grid */}
      <section className="space-y-3">
        <h2 className="text-sm font-bold text-slate-900">Products &amp; Bookable Services</h2>

        {listingsQuery.isLoading ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-40 animate-pulse rounded-2xl border border-slate-200 bg-white" />
            ))}
          </div>
        ) : listingsQuery.error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
            {listingsQuery.error instanceof Error
              ? listingsQuery.error.message
              : 'Could not load nearby listings.'}
          </div>
        ) : listings.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
            <ShoppingBag className="mx-auto h-9 w-9 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-800">
              No matching listings within {formatMetersToKm(radiusMeters)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Try increasing the search radius, clearing filters, or switching categories.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {listings.map((item) => {
              const outOfStock = item.listing_type === 'PRODUCT' && item.stock_qty <= 0;
              const disabled = !item.shop_is_open || outOfStock;
              const discountPct =
                item.mrp_paise && item.mrp_paise > item.price_paise
                  ? Math.round(((item.mrp_paise - item.price_paise) / item.mrp_paise) * 100)
                  : 0;

              return (
                <article
                  key={item.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <div>
                    <div className="flex gap-3">
                      {item.image_url ? (
                        <img
                          src={item.image_url}
                          alt={item.title}
                          loading="lazy"
                          className="h-20 w-20 shrink-0 rounded-xl border border-slate-100 object-cover"
                        />
                      ) : (
                        <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
                          {item.listing_type === 'SERVICE' ? (
                            <Wrench className="h-6 w-6" />
                          ) : (
                            <ShoppingBag className="h-6 w-6" />
                          )}
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              item.listing_type === 'SERVICE'
                                ? 'bg-slate-900 text-white'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {item.listing_type}
                          </span>
                          {discountPct > 0 ? (
                            <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              {discountPct}% OFF
                            </span>
                          ) : null}
                        </div>

                        <h3 className="mt-1 line-clamp-2 text-sm font-bold text-slate-900">
                          {item.title}
                        </h3>

                        <Link
                          to={`/t/${town.slug}/shop/${item.shop_slug}`}
                          className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
                        >
                          {item.shop_name}
                          {item.shop_is_verified ? <BadgeCheck className="h-3.5 w-3.5" /> : null}
                        </Link>
                      </div>
                    </div>

                    {item.description ? (
                      <p className="mt-2 line-clamp-2 text-xs text-slate-600">{item.description}</p>
                    ) : null}
                  </div>

                  <div className="mt-3 flex items-end justify-between border-t border-slate-100 pt-3">
                    <div>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-base font-extrabold text-slate-900">
                          {formatPaiseToInr(item.price_paise)}
                        </span>
                        {item.mrp_paise && item.mrp_paise > item.price_paise ? (
                          <span className="text-xs text-slate-400 line-through">
                            {formatPaiseToInr(item.mrp_paise)}
                          </span>
                        ) : null}
                        <span className="text-[11px] text-slate-500">/ {item.unit_label}</span>
                      </div>

                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                        <span>{item.distance_km} km away</span>
                        {item.listing_type === 'SERVICE' && item.service_duration_mins ? (
                          <span className="inline-flex items-center gap-0.5">
                            <Clock className="h-3 w-3" /> {item.service_duration_mins} min
                          </span>
                        ) : item.listing_type === 'PRODUCT' ? (
                          <span>{item.stock_qty > 0 ? `${item.stock_qty} in stock` : 'Out of stock'}</span>
                        ) : null}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => handleAddToCart(item)}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-500"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {!item.shop_is_open
                        ? 'Closed'
                        : outOfStock
                          ? 'Out of Stock'
                          : item.listing_type === 'SERVICE'
                            ? 'Book'
                            : 'Add'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Single-Shop Basket Conflict Modal */}
      {conflictPrompt ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">Replace current basket?</h3>
            <p className="mt-1.5 text-xs text-slate-600">
              Your basket currently has items from{' '}
              <span className="font-semibold">{conflictPrompt.existingShopName}</span>. Replace it
              with items from <span className="font-semibold">{conflictPrompt.nextShop.name}</span>?
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setConflictPrompt(null)}
                className="flex-1 rounded-xl border border-slate-300 py-2.5 text-xs font-semibold text-slate-700"
              >
                Keep Current
              </button>
              <button
                type="button"
                onClick={() => {
                  const { nextShop, item } = conflictPrompt;
                  replaceCartWithItem(nextShop, {
                    listingId: item.id,
                    title: item.title,
                    listingType: item.listing_type,
                    pricePaise: item.price_paise,
                    unitLabel: item.unit_label,
                    stockQty: item.stock_qty,
                    imageUrl: item.image_url ?? null,
                  });
                  setConflictPrompt(null);
                  setDrawerOpen(true);
                }}
                className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white"
              >
                Replace Basket
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <MapViewModal
        isOpen={mapOpen}
        onClose={() => setMapOpen(false)}
        townSlug={town.slug}
        centerLat={userCoords?.lat ?? town.lat}
        centerLng={userCoords?.lng ?? town.lng}
        radiusMeters={radiusMeters}
        shops={shops}
      />
    </div>
  );
}
