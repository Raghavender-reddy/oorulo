import { useQuery } from '@tanstack/react-query';
import {
  BadgeCheck,
  ChevronDown,
  Layers,
  Map as MapIcon,
  MapPin,
  Search,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Star,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { ListingType, NearbyListing } from '@/entities/listing';
import type { Town } from '@/entities/town';
import { useAuth } from '@/features/auth';
import {
  CartItemAction,
  ShopConflictModal,
  computeCartTotals,
  useCartStore,
  type CartShopMeta,
  type ShopConflictPrompt,
} from '@/features/cart';
import { MapViewModal } from '@/features/geo-map';
import { ListingDetailModal } from '@/features/listing-detail';
import { useTownContext } from '@/features/town-discovery';
import { listingRepository, shopRepository } from '@/shared/config/container';
import { formatMetersToKm, formatPaiseToInr } from '@/shared/lib/format';
import {
  CARD_PASTEL_TINTS,
  GROCERY_HERO_IMAGES,
  QUICK_CATEGORY_TILES,
  resolveProductImageUrl,
} from '@/shared/lib/productImages';
import { EXPLORE_CATEGORY_STYLES } from '@/shared/ui/uiKit';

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
  const { userCoords, setSwitcherOpen } = useTownContext();
  const { capabilities, openWorkspaceModal } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const viewParam = searchParams.get('view');
  const isCollectionsMode = viewParam === 'collections';

  const { shop: cartShop, items: cartItems, replaceCartWithItem, setDrawerOpen } = useCartStore();
  const cartTotals = computeCartTotals(cartItems, cartShop);

  const [searchInput, setSearchInput] = useState('');
  const [listingTypeFilter, setListingTypeFilter] = useState<'ALL' | ListingType>('ALL');
  const [radiusMeters, setRadiusMeters] = useState<number>(10000);
  const [showFilters, setShowFilters] = useState(false);
  const [activeTileId, setActiveTileId] = useState<string | null>(null);
  const [mapOpen, setMapOpen] = useState(viewParam === 'map');
  const [detailItem, setDetailItem] = useState<NearbyListing | null>(null);
  const [conflictPrompt, setConflictPrompt] = useState<ShopConflictPrompt | null>(null);

  useEffect(() => {
    if (viewParam === 'map') {
      setMapOpen(true);
    }
  }, [viewParam]);

  const handleCloseMap = () => {
    setMapOpen(false);
    if (searchParams.get('view') === 'map') {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete('view');
        return next;
      });
    }
  };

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

  const toCartShopMeta = (item: NearbyListing): CartShopMeta => ({
    id: item.shop_id,
    townId: item.town_id,
    name: item.shop_name,
    slug: item.shop_slug,
    minOrderPaise: item.shop_min_order_paise,
    deliveryFeePaise: item.shop_delivery_fee_paise,
    freeDeliveryAbovePaise: town.free_delivery_above_paise,
    phoneWhatsapp: item.shop_phone_whatsapp,
    upiId: item.shop_upi_id,
  });

  const toCartItemPayload = (item: NearbyListing) => ({
    listingId: item.id,
    title: item.title,
    listingType: item.listing_type,
    pricePaise: item.price_paise,
    unitLabel: item.unit_label,
    stockQty: item.stock_qty,
    imageUrl: resolveProductImageUrl(item.title, item.category, item.image_url),
  });

  const categories = ['All', ...town.enabled_categories];
  const listings = listingsQuery.data?.items ?? [];
  const allNearbyShops = shopsQuery.data ?? [];
  const normalizedSearch = searchInput.trim().toLowerCase();
  const listingShopIds = new Set(listings.map((item) => item.shop_id));

  const displayedShops = allNearbyShops.filter((shop) => {
    if (listingTypeFilter === 'PRODUCT' && shop.shop_kind === 'SERVICE_PROVIDER') {
      return false;
    }
    if (listingTypeFilter === 'SERVICE' && shop.shop_kind === 'RETAIL') {
      return false;
    }
    if (selectedCategory !== 'All') {
      const catMatch = shop.category.toLowerCase() === selectedCategory.toLowerCase();
      if (!catMatch && !listingShopIds.has(shop.id)) {
        return false;
      }
    }
    if (normalizedSearch.length > 0) {
      const textMatch =
        shop.name.toLowerCase().includes(normalizedSearch) ||
        shop.category.toLowerCase().includes(normalizedSearch) ||
        (shop.description?.toLowerCase().includes(normalizedSearch) ?? false);
      if (!textMatch && !listingShopIds.has(shop.id)) {
        return false;
      }
    }
    return true;
  });

  const handleQuickTileClick = (tileId: string, categoryFilter: string, searchHint?: string) => {
    if (activeTileId === tileId) {
      setActiveTileId(null);
      onSelectCategory('All');
      setSearchInput('');
      return;
    }
    setActiveTileId(tileId);
    const matchedCategory = categories.find(
      (cat) => cat.toLowerCase() === categoryFilter.toLowerCase(),
    );
    if (matchedCategory) {
      onSelectCategory(matchedCategory);
      setSearchInput(searchHint ?? '');
    } else {
      onSelectCategory('All');
      setSearchInput(searchHint ?? categoryFilter);
    }
  };

  const openCollectionsView = () => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('view', 'collections');
      return next;
    });
  };

  return (
    <div className="pb-6">
      {/* Full-Bleed Vibrant Emerald Hero Header matching Screen 1 */}
      {!isCollectionsMode ? (
        <>
          <section className="relative -mx-4 -mt-5 overflow-hidden bg-gradient-to-br from-[#0a8743] via-[#109a4e] to-[#0b7a3c] px-4 pt-4 pb-11 text-white sm:mx-0 sm:mt-0 sm:rounded-t-3xl">
            {/* Subtle top bar: Town Pill + White Search Input + White Cart Pill */}
            <div className="relative z-10 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSwitcherOpen(true)}
                aria-label="Switch town"
                className="inline-flex h-10 max-w-[132px] shrink-0 items-center gap-1 rounded-full bg-white/15 px-3 text-xs font-bold text-white backdrop-blur-xs transition hover:bg-white/25"
              >
                <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-100" aria-hidden="true" />
                <span className="truncate">{town.name}</span>
                <ChevronDown className="h-3 w-3 shrink-0 opacity-85" aria-hidden="true" />
              </button>

              <div className="relative flex h-10 flex-1 items-center rounded-full bg-white px-3 shadow-xs">
                <Search className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => {
                    setActiveTileId(null);
                    setSearchInput(e.target.value);
                  }}
                  placeholder="Search..."
                  className="w-full bg-transparent px-2 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowFilters((v) => !v)}
                  aria-label="Toggle search filters"
                  className={`rounded-full p-1 transition ${
                    showFilters
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open shopping basket"
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-white px-3 text-xs font-extrabold text-slate-900 shadow-xs transition hover:bg-emerald-50"
              >
                <ShoppingCart className="h-4 w-4 text-slate-900" aria-hidden="true" />
                <span>{cartTotals.itemCount}</span>
              </button>
            </div>

            {/* Hero Copy + Produce Basket Visual */}
            <div className="relative z-10 mt-4 flex items-center justify-between gap-3">
              <div className="max-w-[58%]">
                <span className="inline-block rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-emerald-50">
                  OoruLo • 15 MINS EXPRESS
                </span>
                <h1 className="mt-1.5 text-[21px] font-extrabold leading-[1.18] tracking-tight text-white sm:text-2xl">
                  Your Ooru&apos;s Superfast Grocery Store
                </h1>
                <p className="mt-1.5 text-xs font-medium leading-relaxed text-emerald-100">
                  Fresh harvest from local stores in {town.name}
                </p>

                {capabilities.hasMultipleRoles ? (
                  <button
                    type="button"
                    onClick={openWorkspaceModal}
                    className="mt-2.5 inline-flex items-center gap-1 rounded-full bg-white/18 px-3 py-1 text-[11px] font-bold text-white backdrop-blur-xs hover:bg-white/28"
                  >
                    <Layers className="h-3 w-3" aria-hidden="true" />
                    Switch Admin / View
                  </button>
                ) : null}
              </div>

              <div className="relative shrink-0">
                <img
                  src={GROCERY_HERO_IMAGES.promoVeg}
                  alt="Fresh vegetable basket"
                  className="h-24 w-32 rounded-2xl border-2 border-white/25 object-cover shadow-lg sm:h-28 sm:w-40"
                />
              </div>
            </div>
          </section>

          {/* Overlapping White Rounded-Top Sheet */}
          <div className="relative z-10 -mx-4 -mt-6 space-y-5 rounded-t-[28px] bg-white px-4 pt-5 pb-4 sm:mx-0 sm:rounded-b-3xl sm:border sm:border-t-0 sm:border-slate-100">
            {showFilters ? (
              <FilterDrawer
                listingTypeFilter={listingTypeFilter}
                setListingTypeFilter={setListingTypeFilter}
                radiusMeters={radiusMeters}
                setRadiusMeters={setRadiusMeters}
                categories={categories}
                selectedCategory={selectedCategory}
                onSelectCategory={(c) => {
                  setActiveTileId(null);
                  onSelectCategory(c);
                }}
                onOpenMap={() => setMapOpen(true)}
              />
            ) : null}

            {/* 4x2 Pastel Category Grid with label inside tile */}
            <section aria-label="Quick grocery categories">
              <div className="grid grid-cols-4 gap-2.5 sm:gap-3.5">
                {QUICK_CATEGORY_TILES.map((tile) => {
                  const isSelected = activeTileId === tile.id;
                  const matchingCartCount = cartItems
                    .filter((ci) =>
                      tile.searchHint
                        ? ci.title.toLowerCase().includes(tile.searchHint)
                        : false,
                    )
                    .reduce((sum, ci) => sum + ci.qty, 0);

                  return (
                    <button
                      key={tile.id}
                      type="button"
                      onClick={() =>
                        handleQuickTileClick(tile.id, tile.categoryFilter, tile.searchHint)
                      }
                      className={`relative flex flex-col items-center justify-between rounded-2xl p-2 text-center transition ${tile.bgClass} ${
                        isSelected
                          ? 'ring-2 ring-emerald-600 ring-offset-1'
                          : 'hover:scale-[1.02]'
                      }`}
                    >
                      {matchingCartCount > 0 ? (
                        <span className="absolute -top-1 -right-1 flex items-center gap-0.5 rounded-full bg-slate-900 px-1.5 py-0.5 text-[9px] font-bold text-white shadow-xs">
                          <ShoppingCart className="h-2.5 w-2.5" aria-hidden="true" />
                          {matchingCartCount}
                        </span>
                      ) : tile.badge ? (
                        <span className="absolute -top-1 -right-1 rounded-full bg-rose-500 px-1.5 py-0.5 text-[9px] font-extrabold text-white shadow-xs">
                          {tile.badge}
                        </span>
                      ) : null}

                      <div className="aspect-square w-full overflow-hidden rounded-xl bg-white/85 p-1">
                        <img
                          src={tile.imageUrl}
                          alt={tile.label}
                          loading="lazy"
                          className="h-full w-full rounded-lg object-cover"
                        />
                      </div>

                      <span className="mt-1.5 w-full truncate text-[11px] font-bold text-slate-900">
                        {tile.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Soft Mint "Morning Harvest Basket" Promo Card matching Screen 1 */}
            <section>
              <button
                type="button"
                onClick={openCollectionsView}
                className="flex w-full items-center justify-between gap-3 rounded-2xl border border-emerald-100 bg-gradient-to-r from-[#eaf8ef] via-[#eefaf2] to-[#dcf4e5] p-3.5 text-left transition hover:brightness-[0.98]"
              >
                <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-full bg-emerald-600 text-center text-white shadow-xs">
                  <span className="text-xs font-black leading-none">20%</span>
                  <span className="text-[10px] font-bold leading-tight">Off</span>
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-extrabold text-slate-900">
                    Morning Harvest Basket
                  </p>
                  <p className="truncate text-[11px] text-slate-600">
                    Freshly picked daily essentials
                  </p>
                  <span className="mt-1.5 inline-block rounded-full bg-slate-900 px-3 py-1 text-[10px] font-extrabold tracking-wide text-white">
                    ORDER NOW
                  </span>
                </div>

                <img
                  src={GROCERY_HERO_IMAGES.promoVeg}
                  alt="Morning Harvest Basket"
                  className="h-16 w-20 shrink-0 rounded-xl object-cover shadow-xs sm:w-24"
                />
              </button>
            </section>

            {/* "Stores to help you save" list matching Screen 1 */}
            {displayedShops.length > 0 ? (
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-extrabold text-slate-900">
                    Stores to help you save
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTileId(null);
                      setSearchInput('');
                      onSelectCategory('All');
                      openCollectionsView();
                    }}
                    className="text-xs font-bold text-emerald-700 hover:underline"
                  >
                    Show all
                  </button>
                </div>

                <div className="divide-y divide-slate-100">
                  {displayedShops.map((shop) => (
                    <Link
                      key={shop.id}
                      to={`/t/${town.slug}/shop/${shop.slug}`}
                      className="flex items-center gap-3 py-3 transition hover:bg-emerald-50/30"
                    >
                      <div className="flex h-13 w-13 shrink-0 items-center justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-50 p-1">
                        <img
                          src={resolveProductImageUrl(
                            shop.name,
                            shop.category,
                            shop.cover_image_url,
                          )}
                          alt={shop.name}
                          loading="lazy"
                          className="h-full w-full rounded-full object-cover"
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <h3 className="truncate text-sm font-extrabold text-slate-900">
                            {shop.name}
                          </h3>
                          {shop.is_verified ? (
                            <BadgeCheck
                              className="h-4 w-4 shrink-0 text-emerald-600"
                              aria-hidden="true"
                            />
                          ) : null}
                        </div>

                        <p className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-slate-600">
                          <Zap
                            className="h-3 w-3 shrink-0 fill-amber-400 text-amber-500"
                            aria-hidden="true"
                          />
                          <span>
                            Delivery in 25 mins • {shop.distance_km ?? 0} km • ₹
                          </span>
                          {shop.review_count > 0 ? (
                            <span className="ml-1 inline-flex items-center gap-0.5 text-slate-600">
                              <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                              {shop.avg_rating.toFixed(1)}
                            </span>
                          ) : null}
                        </p>

                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-amber-100/90 px-2.5 py-0.5 text-[10px] font-bold text-amber-900">
                            In-store price
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              shop.is_open
                                ? 'bg-slate-100 text-slate-700'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {shop.is_open ? 'Low prices' : 'Closed'}
                          </span>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        </>
      ) : null}

      {/* Collections View / Section */}
      <section className={`space-y-4 ${isCollectionsMode ? '' : 'mt-6'}`}>
        {isCollectionsMode ? (
          <div className="space-y-4">
            <div className="text-center">
              <h1 className="text-lg font-extrabold text-[#181725]">Find Products</h1>
            </div>

            <div className="relative flex items-center rounded-2xl bg-[#F2F3F2] px-3.5 py-2.5">
              <Search className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => {
                  setActiveTileId(null);
                  setSearchInput(e.target.value);
                }}
                placeholder={`Search Store in ${town.name}...`}
                className="w-full bg-transparent px-2.5 text-xs font-medium text-[#181725] placeholder:text-[#7C7C7C] focus:outline-none sm:text-sm"
              />
            </div>

            {/* UI Kit 2-Column Bordered Pastel Explore Categories */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {EXPLORE_CATEGORY_STYLES.map((card) => {
                const isSelected =
                  selectedCategory.toLowerCase() === card.category.toLowerCase();
                return (
                  <button
                    key={card.label}
                    type="button"
                    onClick={() => {
                      const matched = categories.find(
                        (c) => c.toLowerCase() === card.category.toLowerCase(),
                      );
                      onSelectCategory(isSelected ? 'All' : (matched ?? 'All'));
                    }}
                    className={`flex flex-col items-center justify-between rounded-2xl border p-3 text-center transition ${card.bgClass} ${
                      isSelected ? 'ring-2 ring-[#53B175]' : card.borderClass
                    }`}
                  >
                    <img
                      src={card.imageUrl}
                      alt={card.label}
                      className="h-20 w-24 rounded-xl object-cover"
                    />
                    <span className="mt-2.5 text-xs font-extrabold leading-tight text-[#181725]">
                      {card.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <FilterDrawer
              listingTypeFilter={listingTypeFilter}
              setListingTypeFilter={setListingTypeFilter}
              radiusMeters={radiusMeters}
              setRadiusMeters={setRadiusMeters}
              categories={categories}
              selectedCategory={selectedCategory}
              onSelectCategory={(c) => {
                setActiveTileId(null);
                onSelectCategory(c);
              }}
              onOpenMap={() => setMapOpen(true)}
            />
          </div>
        ) : null}

        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold leading-tight text-slate-900">
              Groceries
              <span className="block font-normal text-slate-700">Collections</span>
            </h2>
            <p className="mt-0.5 text-xs font-medium text-slate-500">
              {displayedShops.length} shop{displayedShops.length === 1 ? '' : 's'} • {listings.length}{' '}
              item{listings.length === 1 ? '' : 's'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              aria-label="Toggle collection filters"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 hover:border-emerald-400"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open shopping basket"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 text-xs font-extrabold text-white shadow-xs hover:bg-emerald-700"
            >
              <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{cartTotals.itemCount}</span>
            </button>
          </div>
        </div>

        {listingsQuery.isLoading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-56 animate-pulse rounded-3xl bg-white" />
            ))}
          </div>
        ) : listingsQuery.error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
            {listingsQuery.error instanceof Error
              ? listingsQuery.error.message
              : 'Could not load nearby listings.'}
          </div>
        ) : listings.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center">
            <ShoppingBag className="mx-auto h-9 w-9 text-slate-300" aria-hidden="true" />
            <p className="mt-2 text-sm font-semibold text-slate-800">
              No matching listings within {formatMetersToKm(radiusMeters)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Try increasing the search radius, clearing filters, or switching categories.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {listings.map((item, idx) => {
              const outOfStock = item.listing_type === 'PRODUCT' && item.stock_qty <= 0;
              const disabled = !item.shop_is_open || outOfStock;
              const discountPct =
                item.mrp_paise && item.mrp_paise > item.price_paise
                  ? Math.round(((item.mrp_paise - item.price_paise) / item.mrp_paise) * 100)
                  : 0;
              const imgUrl = resolveProductImageUrl(item.title, item.category, item.image_url);
              const pastelBg = CARD_PASTEL_TINTS[idx % CARD_PASTEL_TINTS.length];
              const staggerClass = idx % 2 === 1 ? 'mt-3 sm:mt-0' : '';

              return (
                <article
                  key={item.id}
                  className={`flex flex-col justify-between rounded-3xl border border-black/5 p-3 shadow-2xs transition hover:shadow-md ${pastelBg} ${staggerClass}`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-1">
                      <button
                        type="button"
                        onClick={() => setDetailItem(item)}
                        className="text-left"
                      >
                        <h3 className="line-clamp-2 text-xs font-extrabold leading-snug text-slate-900 sm:text-sm">
                          {item.title}
                        </h3>
                      </button>
                      {discountPct > 0 ? (
                        <span className="shrink-0 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                          -{discountPct}%
                        </span>
                      ) : null}
                    </div>

                    <Link
                      to={`/t/${town.slug}/shop/${item.shop_slug}`}
                      className="mt-0.5 inline-flex max-w-full items-center gap-0.5 truncate text-[10px] font-semibold text-emerald-800 hover:underline"
                    >
                      <span className="truncate">{item.shop_name}</span>
                      {item.shop_is_verified ? (
                        <BadgeCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                      ) : null}
                    </Link>

                    <button
                      type="button"
                      onClick={() => setDetailItem(item)}
                      className="mt-2 block w-full overflow-hidden rounded-2xl bg-white/90 p-1.5"
                    >
                      <img
                        src={imgUrl}
                        alt={item.title}
                        loading="lazy"
                        className="h-24 w-full rounded-xl object-cover sm:h-28"
                      />
                    </button>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-1.5 pt-1">
                    <div className="min-w-0">
                      <span className="block text-sm font-black text-slate-900">
                        {formatPaiseToInr(item.price_paise)}
                      </span>
                      <span className="block truncate text-[10px] font-medium text-slate-500">
                        {item.unit_label}
                      </span>
                    </div>

                    {!item.shop_is_open || outOfStock ? (
                      <span className="rounded-xl bg-white/80 px-2 py-1 text-[10px] font-bold text-slate-500">
                        {!item.shop_is_open ? 'Closed' : 'Out'}
                      </span>
                    ) : (
                      <CartItemAction
                        compact
                        shop={toCartShopMeta(item)}
                        item={toCartItemPayload(item)}
                        disabled={disabled}
                        onShopConflict={(existingShopName) =>
                          setConflictPrompt({
                            existingShopName,
                            pendingShop: toCartShopMeta(item),
                            pendingItem: toCartItemPayload(item),
                          })
                        }
                      />
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ListingDetailModal
        item={detailItem}
        townSlug={town.slug}
        shopMeta={detailItem ? toCartShopMeta(detailItem) : null}
        onClose={() => setDetailItem(null)}
        onShopConflict={(existingShopName, shopMeta, conflictItem) =>
          setConflictPrompt({
            existingShopName,
            pendingShop: shopMeta,
            pendingItem: toCartItemPayload(conflictItem),
          })
        }
      />

      <ShopConflictModal
        prompt={conflictPrompt}
        onCancel={() => setConflictPrompt(null)}
        onReplace={(prompt) => {
          replaceCartWithItem(prompt.pendingShop, prompt.pendingItem);
          setConflictPrompt(null);
        }}
      />

      <MapViewModal
        isOpen={mapOpen}
        onClose={handleCloseMap}
        townSlug={town.slug}
        centerLat={userCoords?.lat ?? town.lat}
        centerLng={userCoords?.lng ?? town.lng}
        radiusMeters={radiusMeters}
        shops={displayedShops}
      />
    </div>
  );
}

interface FilterDrawerProps {
  readonly listingTypeFilter: 'ALL' | ListingType;
  readonly setListingTypeFilter: (val: 'ALL' | ListingType) => void;
  readonly radiusMeters: number;
  readonly setRadiusMeters: (val: number) => void;
  readonly categories: readonly string[];
  readonly selectedCategory: string;
  readonly onSelectCategory: (cat: string) => void;
  readonly onOpenMap: () => void;
}

function FilterDrawer({
  listingTypeFilter,
  setListingTypeFilter,
  radiusMeters,
  setRadiusMeters,
  categories,
  selectedCategory,
  onSelectCategory,
  onOpenMap,
}: FilterDrawerProps) {
  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl bg-slate-100 p-1">
          {(['ALL', 'PRODUCT', 'SERVICE'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setListingTypeFilter(tab)}
              className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                listingTypeFilter === tab
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab === 'ALL' ? 'All' : tab === 'PRODUCT' ? 'Products' : 'Services'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Filter radius"
            value={radiusMeters}
            onChange={(e) => setRadiusMeters(Number(e.target.value))}
            className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-emerald-600 focus:outline-none"
          >
            {RADIUS_OPTIONS.map((radius) => (
              <option key={radius} value={radius}>
                Within {formatMetersToKm(radius)}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onOpenMap}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:border-emerald-400"
          >
            <MapIcon className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            Map
          </button>
        </div>
      </div>

      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
        {categories.map((category) => {
          const active = selectedCategory === category;
          return (
            <button
              key={category}
              type="button"
              onClick={() => onSelectCategory(category)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                active
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'border border-emerald-100 bg-emerald-50/70 text-slate-700 hover:border-emerald-300'
              }`}
            >
              {category}
            </button>
          );
        })}
      </div>
    </div>
  );
}
