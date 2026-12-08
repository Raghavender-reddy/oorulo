import { useQuery } from '@tanstack/react-query';
import {
  BadgeCheck,
  Map as MapIcon,
  MapPin,
  Search,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Star,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { ListingType, NearbyListing } from '@/entities/listing';
import type { Town } from '@/entities/town';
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
  const [searchParams, setSearchParams] = useSearchParams();
  const isCollectionsMode = searchParams.get('view') === 'collections';

  const { shop: cartShop, items: cartItems, replaceCartWithItem, setDrawerOpen } = useCartStore();
  const cartTotals = computeCartTotals(cartItems, cartShop);

  const [searchInput, setSearchInput] = useState('');
  const [listingTypeFilter, setListingTypeFilter] = useState<'ALL' | ListingType>('ALL');
  const [radiusMeters, setRadiusMeters] = useState<number>(10000);
  const [showFilters, setShowFilters] = useState(false);
  const [activeTileId, setActiveTileId] = useState<string | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<NearbyListing | null>(null);
  const [conflictPrompt, setConflictPrompt] = useState<ShopConflictPrompt | null>(null);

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
    <div className="space-y-5 pb-6">
      {/* Center Screen Hero: Vibrant Emerald Search + Cart Pill + Fresh Veggies Header */}
      {!isCollectionsMode ? (
        <section className="overflow-hidden rounded-3xl bg-gradient-to-b from-[#0b8a44] via-[#139c4f] to-[#0a7a3b] text-white shadow-md">
          {/* Integrated White Search Bar & Cart Badge */}
          <div className="flex items-center gap-2.5 px-4 pt-4">
            <div className="relative flex flex-1 items-center rounded-full bg-white px-3.5 py-2 shadow-xs">
              <Search className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => {
                  setActiveTileId(null);
                  setSearchInput(e.target.value);
                }}
                placeholder={`Search rice, milk, veggies in ${town.name}...`}
                className="w-full bg-transparent px-2.5 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none sm:text-sm"
              />
              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                aria-label="Toggle search filters"
                className={`rounded-full p-1 transition ${
                  showFilters ? 'bg-emerald-100 text-emerald-700' : 'text-slate-500 hover:bg-slate-100'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open shopping basket"
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-extrabold text-slate-900 shadow-xs transition hover:bg-emerald-50"
            >
              <ShoppingCart className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <span>{cartTotals.itemCount}</span>
            </button>
          </div>

          {/* Headline + Town Quick Controls */}
          <div className="px-4 pt-3.5 pb-2">
            <div className="flex items-start justify-between gap-2">
              <h1 className="text-[22px] font-extrabold leading-tight tracking-tight sm:text-2xl">
                Find Your Daily
                <br />
                Grocery
              </h1>

              <div className="flex flex-col items-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setSwitcherOpen(true)}
                  className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-xs hover:bg-white/25"
                >
                  <MapPin className="h-3 w-3 text-emerald-200" aria-hidden="true" />
                  {town.name}
                </button>
                <button
                  type="button"
                  onClick={() => setMapOpen(true)}
                  className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-xs hover:bg-white/25"
                >
                  <MapIcon className="h-3 w-3 text-emerald-200" aria-hidden="true" />
                  Map • {formatMetersToKm(radiusMeters)}
                </button>
              </div>
            </div>
          </div>

          {/* Lush Fresh Produce Strip along hero bottom edge */}
          <div className="relative mt-1 h-24 w-full overflow-hidden sm:h-32">
            <img
              src={GROCERY_HERO_IMAGES.heroVeggies}
              alt="Fresh local groceries and vegetables"
              className="h-full w-full object-cover object-center"
            />
            <div className="pointer-events-none absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-[#0d8c45] to-transparent" />
          </div>
        </section>
      ) : null}

      {/* Expandable Filter Panel (or visible in Collections Mode) */}
      {showFilters || isCollectionsMode ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
          {isCollectionsMode ? (
            <div className="relative flex items-center rounded-full border border-slate-200 bg-slate-50 px-3.5 py-2">
              <Search className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => {
                  setActiveTileId(null);
                  setSearchInput(e.target.value);
                }}
                placeholder={`Search collections in ${town.name}...`}
                className="w-full bg-transparent px-2.5 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none sm:text-sm"
              />
            </div>
          ) : null}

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
                onClick={() => setMapOpen(true)}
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
                  onClick={() => {
                    setActiveTileId(null);
                    onSelectCategory(category);
                  }}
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
      ) : null}

      {/* 4x2 Pastel Quick Category Grid & Promo Banners (Home Mode) */}
      {!isCollectionsMode ? (
        <>
          <section aria-label="Quick grocery categories">
            <div className="grid grid-cols-4 gap-2.5 sm:gap-4">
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
                    className="group flex flex-col items-center text-center"
                  >
                    <div
                      className={`relative aspect-square w-full overflow-hidden rounded-2xl p-1.5 transition ${tile.bgClass} ${
                        isSelected
                          ? 'ring-2 ring-emerald-600 ring-offset-1'
                          : 'group-hover:scale-[1.03]'
                      }`}
                    >
                      <img
                        src={tile.imageUrl}
                        alt={tile.label}
                        loading="lazy"
                        className="h-full w-full rounded-xl object-cover"
                      />
                      {matchingCartCount > 0 ? (
                        <span className="absolute top-1 right-1 flex items-center gap-0.5 rounded-full bg-slate-900 px-1.5 py-0.5 text-[9px] font-bold text-white">
                          <ShoppingCart className="h-2.5 w-2.5" aria-hidden="true" />
                          {matchingCartCount}
                        </span>
                      ) : tile.badge ? (
                        <span className="absolute top-1 right-1 rounded-full bg-slate-900 px-1.5 py-0.5 text-[9px] font-bold text-white">
                          {tile.badge}
                        </span>
                      ) : null}
                    </div>
                    <span className="mt-1.5 w-full truncate text-[11px] font-semibold text-slate-800">
                      {tile.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Horizontal Promotional Banner Strip */}
          <section className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={openCollectionsView}
              className="relative flex w-[84%] max-w-sm shrink-0 items-center justify-between overflow-hidden rounded-2xl bg-gradient-to-r from-[#144717] via-[#277a1d] to-[#5aa726] p-4 text-left text-white shadow-sm transition hover:brightness-105"
            >
              <div className="z-10 max-w-[58%] space-y-1">
                <span className="inline-block rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-50">
                  Save up to 20%
                </span>
                <p className="text-sm font-semibold leading-tight text-emerald-50">
                  Healthy &amp; Fresh
                </p>
                <p className="text-lg font-black uppercase tracking-tight">VEGETABLES</p>
                <span className="inline-block rounded-lg bg-slate-950/80 px-2.5 py-1 text-[10px] font-bold text-white">
                  ORDER NOW
                </span>
              </div>
              <img
                src={GROCERY_HERO_IMAGES.promoVeg}
                alt="Fresh vegetable basket"
                className="h-24 w-28 shrink-0 rounded-xl object-cover shadow-md"
              />
            </button>

            <button
              type="button"
              onClick={openCollectionsView}
              className="relative flex w-[76%] max-w-xs shrink-0 items-center justify-between overflow-hidden rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 p-4 text-left text-white shadow-sm transition hover:brightness-105"
            >
              <div className="z-10 max-w-[58%] space-y-1">
                <span className="inline-block rounded-full bg-white/25 px-2 py-0.5 text-[10px] font-bold">
                  Morning Fresh
                </span>
                <p className="text-base font-extrabold leading-tight">Dairy &amp; Bakery</p>
                <span className="inline-block rounded-lg bg-slate-950/80 px-2.5 py-1 text-[10px] font-bold text-white">
                  EXPLORE
                </span>
              </div>
              <img
                src={GROCERY_HERO_IMAGES.promoBakery}
                alt="Fresh bakery & dairy"
                className="h-24 w-24 shrink-0 rounded-xl object-cover shadow-md"
              />
            </button>
          </section>

          {/* Horizontal Town Category Filter Pills */}
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
            {categories.map((category) => {
              const active = selectedCategory === category;
              return (
                <button
                  key={category}
                  type="button"
                  onClick={() => {
                    setActiveTileId(null);
                    setSearchInput('');
                    onSelectCategory(category);
                  }}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'border border-slate-200 bg-white text-slate-700 hover:border-emerald-300'
                  }`}
                >
                  {category}
                </button>
              );
            })}
          </div>

          {/* "Stores to help you save" list matching Center Phone */}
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

              <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
                {displayedShops.map((shop) => (
                  <Link
                    key={shop.id}
                    to={`/t/${town.slug}/shop/${shop.slug}`}
                    className="flex items-center gap-3.5 p-3.5 transition hover:bg-emerald-50/40"
                  >
                    <img
                      src={resolveProductImageUrl(shop.name, shop.category, shop.cover_image_url)}
                      alt={shop.name}
                      loading="lazy"
                      className="h-14 w-14 shrink-0 rounded-2xl border border-slate-100 object-cover"
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1">
                        <h3 className="truncate text-sm font-extrabold text-slate-900">
                          {shop.name}
                        </h3>
                        {shop.is_verified ? (
                          <BadgeCheck className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                        ) : null}
                      </div>

                      <p className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                        <Zap className="h-3 w-3 fill-emerald-600 text-emerald-600" aria-hidden="true" />
                        <span>
                          Fast delivery • {shop.distance_km ?? 0} km
                        </span>
                        {shop.review_count > 0 ? (
                          <span className="ml-1 inline-flex items-center gap-0.5 text-slate-600">
                            <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                            {shop.avg_rating.toFixed(1)}
                          </span>
                        ) : null}
                      </p>

                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                          In-store price
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                            shop.is_open
                              ? 'bg-emerald-50 text-emerald-800'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {shop.is_open ? 'Low prices • OPEN' : 'CLOSED'}
                        </span>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : null}

      {/* Left Screen: "Groceries Collections" Staggered Pastel 2-Column Catalog */}
      <section className="space-y-3">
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
                      className="mt-2 block w-full overflow-hidden rounded-2xl bg-white/85 p-1.5"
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
        onClose={() => setMapOpen(false)}
        townSlug={town.slug}
        centerLat={userCoords?.lat ?? town.lat}
        centerLng={userCoords?.lng ?? town.lng}
        radiusMeters={radiusMeters}
        shops={displayedShops}
      />
    </div>
  );
}
