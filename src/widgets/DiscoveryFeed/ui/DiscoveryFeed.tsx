import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BadgeCheck,
  ChevronDown,
  Clock,
  Flame,
  Layers,
  Map as MapIcon,
  MapPin,
  Search,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Star,
  Tag,
  User,
  Zap,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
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
import { NotificationBell } from '@/features/notifications';
import { useTownContext } from '@/features/town-discovery';
import { listingRepository, shopRepository } from '@/shared/config/container';
import { formatMetersToKm, formatPaiseToInr } from '@/shared/lib/format';
import {
  CARD_PASTEL_TINTS,
  GROCERY_HERO_IMAGES,
  TOP_CATEGORY_CARDS,
  resolveProductImageUrl,
} from '@/shared/lib/productImages';
import {
  TEMPLATE_GROCERY_SPECS,
  buildTemplateListings,
} from '@/shared/lib/templateGroceries';
import { EXPLORE_CATEGORY_STYLES } from '@/shared/ui/uiKit';

export interface DiscoveryFeedProps {
  readonly town: Town;
  readonly selectedCategory: string;
  readonly onSelectCategory: (category: string) => void;
}

const RADIUS_OPTIONS = [2000, 5000, 10000, 15000] as const;

function formatFlashCountdown(secondsLeft: number): string {
  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  return `${String(mins).padStart(2, '0')}m : ${String(secs).padStart(2, '0')}s left`;
}

export function DiscoveryFeed({
  town,
  selectedCategory,
  onSelectCategory,
}: DiscoveryFeedProps) {
  const navigate = useNavigate();
  const { userCoords, setSwitcherOpen } = useTownContext();
  const { capabilities, openWorkspaceModal } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const viewParam = searchParams.get('view');
  const isCollectionsMode = viewParam === 'collections';

  const { shop: cartShop, items: cartItems, replaceCartWithItem, setDrawerOpen } = useCartStore();
  const cartTotals = computeCartTotals(cartItems, cartShop);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const [searchInput, setSearchInput] = useState('');
  const [listingTypeFilter, setListingTypeFilter] = useState<'ALL' | ListingType>('ALL');
  const [radiusMeters, setRadiusMeters] = useState<number>(10000);
  const [showFilters, setShowFilters] = useState(false);
  const [activeTileId, setActiveTileId] = useState<string | null>(null);
  const [mapOpen, setMapOpen] = useState(viewParam === 'map');
  const [detailItem, setDetailItem] = useState<NearbyListing | null>(null);
  const [conflictPrompt, setConflictPrompt] = useState<ShopConflictPrompt | null>(null);
  const [flashSecondsLeft, setFlashSecondsLeft] = useState(258);

  useEffect(() => {
    const id = window.setInterval(() => {
      setFlashSecondsLeft((prev) => (prev > 1 ? prev - 1 : 258));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (viewParam === 'map') {
      setMapOpen(true);
    }
    if (viewParam === 'search') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 60);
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
  const liveListings = listingsQuery.data?.items ?? [];
  const allNearbyShops = shopsQuery.data ?? [];
  const normalizedSearch = searchInput.trim().toLowerCase();
  const anchorShop = allNearbyShops.find((shop) => shop.is_open) ?? allNearbyShops[0] ?? null;
  const templateListings = buildTemplateListings(town, anchorShop);
  const templateSpecMap = new Map(TEMPLATE_GROCERY_SPECS.map((s) => [s.id, s]));

  const liveByNormalizedTitle = new Map(
    liveListings.map((item) => [item.title.trim().toLowerCase(), item]),
  );

  const matchingTemplateListings = templateListings.filter((item) => {
    if (liveByNormalizedTitle.has(item.title.trim().toLowerCase())) {
      return false;
    }
    if (listingTypeFilter === 'SERVICE') {
      return false;
    }
    if (selectedCategory !== 'All') {
      const catMatch = item.category.toLowerCase() === selectedCategory.toLowerCase();
      if (!catMatch) {
        return false;
      }
    }
    if (normalizedSearch.length > 0) {
      const haystack = `${item.title} ${item.category} ${item.description ?? ''}`.toLowerCase();
      if (!haystack.includes(normalizedSearch)) {
        return false;
      }
    }
    return true;
  });

  const listings = [...liveListings, ...matchingTemplateListings];
  const listingShopIds = new Set(liveListings.map((item) => item.shop_id));
  const showCollectionsSection =
    isCollectionsMode ||
    normalizedSearch.length > 0 ||
    selectedCategory !== 'All' ||
    activeTileId !== null;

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

  const resolveFeaturedItem = (templateId: string): NearbyListing | null => {
    const templateItem = templateListings.find((item) => item.id === templateId);
    if (!templateItem) {
      return null;
    }
    return liveByNormalizedTitle.get(templateItem.title.trim().toLowerCase()) ?? templateItem;
  };

  const featuredFlashItems = TEMPLATE_GROCERY_SPECS.filter((s) => s.section === 'flash')
    .map((s) => resolveFeaturedItem(s.id))
    .filter((item): item is NearbyListing => item !== null);

  const featuredFlashIds = new Set(featuredFlashItems.map((i) => i.id));
  const extraLiveFlash = liveListings.filter((i) => !featuredFlashIds.has(i.id));
  const flashDeals =
    normalizedSearch.length > 0 || selectedCategory !== 'All' || activeTileId !== null
      ? listings.slice(0, 8)
      : [...featuredFlashItems, ...extraLiveFlash].slice(0, 8);

  const featuredBestsellerItems = TEMPLATE_GROCERY_SPECS.filter((s) => s.section === 'bestseller')
    .map((s) => resolveFeaturedItem(s.id))
    .filter((item): item is NearbyListing => item !== null);

  const featuredBestIds = new Set(featuredBestsellerItems.map((i) => i.id));
  const extraLiveBest = liveListings.filter(
    (i) => !featuredFlashIds.has(i.id) && !featuredBestIds.has(i.id),
  );
  const bestsellers =
    normalizedSearch.length > 0 || selectedCategory !== 'All' || activeTileId !== null
      ? listings.slice(0, 6)
      : [...featuredBestsellerItems, ...extraLiveBest].slice(0, 6);

  return (
    <div className="pb-6">
      {!isCollectionsMode ? (
        <div className="-mx-4 -mt-5 bg-white px-4 pt-3 pb-4 sm:mx-0 sm:mt-0 sm:rounded-3xl sm:border sm:border-slate-100">
          {/* Template 3 Clean White Header */}
          <header className="space-y-3 border-b border-slate-100 pb-3.5">
            <div className="flex items-start justify-between gap-2">
              <button
                type="button"
                onClick={() => setSwitcherOpen(true)}
                aria-label="Switch town"
                className="min-w-0 text-left"
              >
                <span className="inline-flex items-center gap-1 text-sm font-extrabold text-[#144d29]">
                  <MapPin className="h-4 w-4 shrink-0 text-[#16a34a]" aria-hidden="true" />
                  <span className="truncate">{town.name}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </span>
                <span className="block truncate pl-5 text-[11px] font-medium text-slate-500">
                  {town.state ? `${town.name}, ${town.state}` : `Local stores in ${town.name}`}
                </span>
                <span className="mt-0.5 flex items-center gap-1 pl-5 text-[10px] font-extrabold tracking-wide text-[#13803c]">
                  <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                  15 MINS DELIVERY
                </span>
              </button>

              <div className="flex shrink-0 items-center gap-1.5">
                {capabilities.hasMultipleRoles ? (
                  <button
                    type="button"
                    onClick={openWorkspaceModal}
                    title="Switch role view"
                    className="inline-flex h-8 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-bold text-[#144d29] hover:bg-emerald-100"
                  >
                    <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">View</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => searchInputRef.current?.focus()}
                  aria-label="Focus search"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={openCollectionsView}
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50"
                >
                  <Tag className="h-3 w-3 text-[#144d29]" aria-hidden="true" />
                  Offers
                </button>

                <NotificationBell />

                <button
                  type="button"
                  onClick={() => navigate('/profile')}
                  aria-label="Account profile"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                >
                  <User className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Full-Width Search Pill with 10% OFF Coupon Badge */}
            <div className="flex h-11 items-center gap-2 rounded-full border border-slate-200 bg-slate-50/70 px-3.5 shadow-2xs focus-within:border-[#144d29] focus-within:bg-white">
              <Search className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchInput}
                onChange={(e) => {
                  setActiveTileId(null);
                  setSearchInput(e.target.value);
                }}
                placeholder="Search fresh milk, tomatoes, bread..."
                className="w-full bg-transparent text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none sm:text-sm"
              />
              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#e6f6ec] px-2 py-0.5 text-[10px] font-extrabold text-[#167e3c]">
                10% OFF coupon
              </span>
              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                aria-label="Toggle filters"
                className={`rounded-full p-1.5 transition ${
                  showFilters
                    ? 'bg-[#e6f6ec] text-[#144d29]'
                    : 'text-slate-500 hover:bg-slate-200/70'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </header>

          {showFilters ? (
            <div className="mt-4">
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

          {/* HERO BANNER matching Template 3 */}
          <section className="mt-4 space-y-2">
            <p className="text-[11px] font-extrabold tracking-wider text-[#144d29]">
              HERO BANNER
            </p>
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#0e5c2c] via-[#137c3d] to-[#199e4e] p-4 text-white shadow-sm sm:p-5">
              <div className="flex items-center justify-between gap-3">
                <div className="max-w-[62%] space-y-1.5">
                  <h1 className="text-lg font-extrabold leading-tight tracking-tight sm:text-xl">
                    FARM-FRESH IN 15 MINS
                  </h1>
                  <p className="text-xs font-bold text-emerald-50 sm:text-sm">
                    Up to 50% OFF • Fresh Fruits &amp; Veggies
                  </p>
                  <p className="text-[11px] text-emerald-100/90">
                    Direct from local ooru farms • Pure freshness
                  </p>
                  <button
                    type="button"
                    onClick={openCollectionsView}
                    className="mt-1 inline-flex items-center gap-1 rounded-full bg-black/25 px-3.5 py-1.5 text-xs font-bold text-white backdrop-blur-xs transition hover:bg-black/35"
                  >
                    Shop Now <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <img
                  src={GROCERY_HERO_IMAGES.promoVeg}
                  alt="Fresh farm harvest bowl"
                  className="-mr-2 h-24 w-32 shrink-0 object-contain drop-shadow-md sm:mr-0 sm:h-28 sm:w-40"
                />
              </div>

              <div className="mt-3 flex items-center justify-center gap-1.5" aria-hidden="true">
                <span className="h-1.5 w-5 rounded-full bg-white" />
                <span className="h-1.5 w-1.5 rounded-full bg-white/45" />
                <span className="h-1.5 w-1.5 rounded-full bg-white/45" />
                <span className="h-1.5 w-1.5 rounded-full bg-white/45" />
              </div>
            </div>
          </section>

          {/* TOP CATEGORIES (4 Cards) matching Template 3 */}
          <section aria-label="Top categories" className="mt-5 space-y-2.5">
            <p className="text-[11px] font-extrabold tracking-wider text-[#144d29]">
              TOP CATEGORIES
            </p>
            <div className="grid grid-cols-4 gap-2 sm:gap-3">
              {TOP_CATEGORY_CARDS.map((tile) => {
                const isSelected = activeTileId === tile.id;
                return (
                  <button
                    key={tile.id}
                    type="button"
                    onClick={() =>
                      handleQuickTileClick(tile.id, tile.categoryFilter, tile.searchHint)
                    }
                    className={`flex flex-col overflow-hidden rounded-2xl border bg-white text-left transition ${
                      isSelected
                        ? 'border-[#144d29] ring-2 ring-[#144d29]/25'
                        : 'border-slate-200 hover:border-emerald-300'
                    }`}
                  >
                    <div className="flex h-16 w-full items-center justify-center overflow-hidden bg-white p-1.5 sm:h-20">
                      <img
                        src={tile.imageUrl}
                        alt={tile.label}
                        className="h-full w-full object-contain"
                      />
                    </div>
                    <div className="p-2">
                      <p className="line-clamp-2 text-[10px] font-extrabold leading-tight text-slate-900 sm:text-xs">
                        {tile.label}
                      </p>
                      <p className="mt-0.5 text-[9px] font-bold text-slate-400">
                        {tile.subtitle}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* FLASH DEALS • 15 MINS matching Template 3 */}
          {flashDeals.length > 0 ? (
            <section aria-label="Flash deals of the day" className="mt-6 space-y-2.5">
              <p className="text-[10px] font-extrabold tracking-wider text-[#144d29]">
                FLASH DEALS • 15 MINS
              </p>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 sm:text-lg">
                    Flash Deals of the Day ⚡
                  </h2>
                  <p className="text-[11px] font-semibold text-slate-500">
                    {formatFlashCountdown(flashSecondsLeft)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openCollectionsView}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#144d29] hover:underline"
                >
                  See All <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1 sm:grid sm:grid-cols-4">
                {flashDeals.map((item, idx) => {
                  const outOfStock = item.listing_type === 'PRODUCT' && item.stock_qty <= 0;
                  const disabled = !item.shop_is_open || outOfStock;
                  const discountPct =
                    item.mrp_paise && item.mrp_paise > item.price_paise
                      ? Math.round(((item.mrp_paise - item.price_paise) / item.mrp_paise) * 100)
                      : 0;
                  const imgUrl = resolveProductImageUrl(item.title, item.category, item.image_url);

                  return (
                    <article
                      key={item.id}
                      className="flex w-[158px] shrink-0 flex-col justify-between rounded-2xl border border-slate-200 bg-white p-2.5 sm:w-auto"
                    >
                      <div>
                        <div className="mb-1.5 flex items-center justify-between">
                          {templateSpecMap.get(item.id)?.badgeText ? (
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold text-white ${
                                templateSpecMap.get(item.id)?.badgeTone === 'orange'
                                  ? 'bg-[#f97316]'
                                  : 'bg-[#16a34a]'
                              }`}
                            >
                              {templateSpecMap.get(item.id)?.badgeText}
                            </span>
                          ) : discountPct > 0 ? (
                            <span className="rounded-md bg-[#16a34a] px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                              {discountPct}% OFF
                            </span>
                          ) : idx % 3 === 2 ? (
                            <span className="rounded-md bg-[#f97316] px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                              Bestseller
                            </span>
                          ) : (
                            <span className="rounded-md bg-[#16a34a] px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                              15% OFF
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => setDetailItem(item)}
                          className="flex h-24 w-full items-center justify-center rounded-xl bg-white p-1"
                        >
                          <img
                            src={imgUrl}
                            alt={item.title}
                            loading="lazy"
                            className="max-h-22 w-auto object-contain"
                          />
                        </button>

                        <p className="mt-1 truncate text-[10px] text-slate-400">
                          {templateSpecMap.get(item.id)?.tagLine ??
                            `${item.title} • ${item.unit_label}`}
                        </p>
                        <button
                          type="button"
                          onClick={() => setDetailItem(item)}
                          className="mt-0.5 block w-full text-left"
                        >
                          <h3 className="truncate text-xs font-extrabold text-slate-900">
                            {item.title}
                          </h3>
                        </button>
                        <p className="truncate text-[10px] font-medium text-slate-500">
                          {item.unit_label}
                        </p>
                      </div>

                      <div className="mt-2.5 flex items-end justify-between gap-1.5">
                        <div className="min-w-0">
                          <span className="block text-sm font-extrabold text-slate-900">
                            {formatPaiseToInr(item.price_paise)}
                          </span>
                          {item.mrp_paise && item.mrp_paise > item.price_paise ? (
                            <span className="block text-[10px] text-slate-400 line-through">
                              {formatPaiseToInr(item.mrp_paise)}
                            </span>
                          ) : null}
                        </div>

                        <CartItemAction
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
                          compact
                        />
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* BESTSELLERS NEAR YOU matching Template 3 */}
          {bestsellers.length > 0 ? (
            <section aria-label="Bestsellers near you" className="mt-6 space-y-2.5">
              <p className="inline-flex items-center gap-1 text-[10px] font-extrabold tracking-wider text-[#144d29]">
                BESTSELLERS NEAR YOU
                <Flame className="h-3.5 w-3.5 fill-orange-500 text-orange-500" aria-hidden="true" />
              </p>
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Trending in {town.name}
                </h2>
                <p className="text-[11px] font-medium text-slate-500">Top ordered right now</p>
              </div>

              <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1 sm:grid sm:grid-cols-3">
                {bestsellers.map((item) => {
                  const outOfStock = item.listing_type === 'PRODUCT' && item.stock_qty <= 0;
                  const disabled = !item.shop_is_open || outOfStock;
                  const imgUrl = resolveProductImageUrl(item.title, item.category, item.image_url);

                  return (
                    <article
                      key={`best-${item.id}`}
                      className="flex w-[262px] shrink-0 items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-2.5 sm:w-auto"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setDetailItem(item)}
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-50 p-1"
                        >
                          <img
                            src={imgUrl}
                            alt={item.title}
                            loading="lazy"
                            className="h-full w-full object-contain"
                          />
                        </button>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => setDetailItem(item)}
                            className="block w-full truncate text-left text-xs font-extrabold text-slate-900"
                          >
                            {item.title}
                          </button>
                          <p className="text-[10px] text-slate-500">{item.unit_label}</p>
                          <p className="mt-0.5 text-xs font-extrabold text-slate-900">
                            {formatPaiseToInr(item.price_paise)}
                          </p>
                        </div>
                      </div>

                      <CartItemAction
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
                        compact
                      />
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* "Stores to help you save" */}
          {displayedShops.length > 0 ? (
            <section className="mt-6 space-y-2.5">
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
                  className="text-xs font-bold text-[#144d29] hover:underline"
                >
                  Show all
                </button>
              </div>

              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-3">
                {displayedShops.map((shop) => (
                  <Link
                    key={shop.id}
                    to={`/t/${town.slug}/shop/${shop.slug}`}
                    className="flex items-center gap-3 py-3 transition hover:bg-emerald-50/30"
                  >
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-50 p-1">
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
                            className="h-4 w-4 shrink-0 text-[#16a34a]"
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
                          Delivery in 15 mins • {shop.distance_km ?? 0} km
                        </span>
                        {shop.review_count > 0 ? (
                          <span className="ml-1 inline-flex items-center gap-0.5 text-slate-600">
                            <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                            {shop.avg_rating.toFixed(1)}
                          </span>
                        ) : null}
                      </p>

                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-[#e6f6ec] px-2.5 py-0.5 text-[10px] font-bold text-[#144d29]">
                          Kirana Price
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            shop.is_open
                              ? 'bg-slate-100 text-slate-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {shop.is_open ? 'Open now' : 'Closed'}
                        </span>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {/* Collections View / Section */}
      {showCollectionsSection ? (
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
      ) : null}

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
