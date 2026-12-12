import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  ChevronDown,
  Clock,
  Flame,
  Layers,
  Map as MapIcon,
  MapPin,
  Mic,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Star,
  Tag,
  User,
  UtensilsCrossed,
  X,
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
import { getSupabaseClient } from '@/shared/lib/supabase';
import {
  GROCERY_HERO_IMAGES,
  resolveProductImageUrl,
} from '@/shared/lib/productImages';
import {
  MART_CATEGORIES,
  TEMPLATE_RESTAURANTS,
  isFoodRestaurantCategory,
} from '@/shared/lib/martCategories';
import {
  TEMPLATE_GROCERY_SPECS,
  buildTemplateListings,
} from '@/shared/lib/templateGroceries';

export interface DiscoveryFeedProps {
  readonly town: Town;
  readonly selectedCategory: string;
  readonly onSelectCategory: (category: string) => void;
}

const RADIUS_OPTIONS = [2000, 5000, 10000, 15000] as const;

interface ProductSearchResult {
  readonly product_id: string;
  readonly variant_id: string;
  readonly listing_id: string | null;
  readonly title: string;
  readonly brand: string | null;
  readonly category: string;
  readonly unit_label: string;
  readonly mrp_paise: number | null;
  readonly selling_price_paise: number;
  readonly image_url: string | null;
  readonly in_stock: boolean;
  readonly available_qty: number;
  readonly match_score: number;
}

interface ActiveBanner {
  readonly id: string;
  readonly title: string;
  readonly image_url: string;
  readonly link_url: string | null;
}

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
  const client = getSupabaseClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const viewParam = searchParams.get('view');
  const catParam = searchParams.get('cat');
  const isCollectionsMode = viewParam === 'collections';
  const isSearchMode = viewParam === 'search';

  const { shop: cartShop, items: cartItems, replaceCartWithItem, setDrawerOpen } = useCartStore();
  const cartTotals = computeCartTotals(cartItems, cartShop);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const [searchInput, setSearchInput] = useState('');
  const [homeChannel, setHomeChannel] = useState<'mart' | 'food'>('mart');
  const [sidebarFilter, setSidebarFilter] = useState<string>(catParam || 'all');
  const [sortBy, setSortBy] = useState<'popular' | 'price-asc' | 'discount'>('popular');
  const [listingTypeFilter, setListingTypeFilter] = useState<'ALL' | ListingType>('ALL');
  const [radiusMeters, setRadiusMeters] = useState<number>(10000);
  const [showFilters, setShowFilters] = useState(false);
  const [activeTileId, setActiveTileId] = useState<string | null>(null);
  const [mapOpen, setMapOpen] = useState(viewParam === 'map');
  const [detailItem, setDetailItem] = useState<NearbyListing | null>(null);
  const [conflictPrompt, setConflictPrompt] = useState<ShopConflictPrompt | null>(null);
  const [flashSecondsLeft, setFlashSecondsLeft] = useState(258);
  const [requestStatus, setRequestStatus] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => {
      setFlashSecondsLeft((prev) => (prev > 1 ? prev - 1 : 258));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (catParam) {
      setSidebarFilter(catParam);
    }
  }, [catParam]);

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
        limit: 120,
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

  const fuzzySearchQuery = useQuery({
    queryKey: ['search-products', town.id, normalizedSearch],
    enabled: isSearchMode && normalizedSearch.length >= 2,
    staleTime: 1000 * 30,
    queryFn: async () => {
      const { data, error } = await client.rpc('search_products', {
        p_town_id: town.id,
        p_query: normalizedSearch,
        p_category_id: null,
        p_limit: 12,
      });
      if (error) throw error;
      return (data ?? []) as ProductSearchResult[];
    },
  });

  const bannersQuery = useQuery({
    queryKey: ['storefront-banners', town.id],
    enabled: !isSearchMode && !isCollectionsMode,
    staleTime: 1000 * 60,
    queryFn: async () => {
      const nowIso = new Date().toISOString();
      const { data, error } = await client
        .from('banners')
        .select('id, title, image_url, link_url')
        .eq('is_active', true)
        .lte('starts_at', nowIso)
        .or(`ends_at.is.null,ends_at.gte.${nowIso}`)
        .or(`town_id.is.null,town_id.eq.${town.id}`)
        .order('sort_order', { ascending: true })
        .limit(6);
      if (error) throw error;
      return (data ?? []) as ActiveBanner[];
    },
  });

  const requestMissingItem = async (query: string) => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return;
    }
    const { error } = await client.rpc('request_item', {
      p_query: trimmed,
      p_town_id: town.id,
      p_phone: null,
    });
    setRequestStatus(
      error
        ? error.message
        : `Requested "${trimmed}". Our team will try to source it for ${town.name}.`,
    );
  };

  const openBanner = (banner: ActiveBanner) => {
    if (!banner.link_url) {
      return;
    }
    if (/^https?:\/\//i.test(banner.link_url)) {
      window.open(banner.link_url, '_blank', 'noopener');
    } else {
      navigate(banner.link_url);
    }
  };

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
    !isCollectionsMode &&
    !isSearchMode &&
    (normalizedSearch.length > 0 || selectedCategory !== 'All' || activeTileId !== null);

  const clearViewMode = () => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('view');
      return next;
    });
  };

  const openCategoryItems = (categoryId: string) => {
    setSidebarFilter(categoryId);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('view', 'collections');
      next.set('cat', categoryId);
      return next;
    });
  };

  const SIDEBAR_SUBCATEGORIES = [
    { id: 'all', label: 'All Mart', imageUrl: '/images/grocery/welcome-basket.webp' },
    ...MART_CATEGORIES,
  ];

  const activeSidebarObj = SIDEBAR_SUBCATEGORIES.find((s) => s.id === sidebarFilter);
  const splitPaneListings = [...listings]
    .filter((item) => {
      if (!activeSidebarObj || activeSidebarObj.id === 'all') {
        return true;
      }
      const spec = templateSpecMap.get(item.id);
      if (spec) {
        return spec.martCategoryId === activeSidebarObj.id;
      }
      const hay = `${item.title} ${item.category} ${item.description ?? ''}`.toLowerCase();
      return activeSidebarObj.label
        .toLowerCase()
        .split(/[\s&,-]+/)
        .some((kw) => kw.length > 2 && hay.includes(kw));
    })
    .sort((a, b) => {
      if (sortBy === 'price-asc') {
        return a.price_paise - b.price_paise;
      }
      if (sortBy === 'discount') {
        const aDisc = a.mrp_paise && a.mrp_paise > a.price_paise ? (a.mrp_paise - a.price_paise) / a.mrp_paise : 0;
        const bDisc = b.mrp_paise && b.mrp_paise > b.price_paise ? (b.mrp_paise - b.price_paise) / b.mrp_paise : 0;
        return bDisc - aDisc;
      }
      return 0;
    });

  const liveRestaurants = allNearbyShops.filter((s) => isFoodRestaurantCategory(s.category));
  const restaurantCards = [
    ...liveRestaurants.map((s) => ({
      id: s.id,
      slug: s.slug,
      name: s.name,
      cuisine: s.description || s.category,
      etaMins: 20,
      rating: s.avg_rating || 4.7,
      reviewCount: s.review_count || 120,
      pureVeg: false,
      offerText: s.is_open ? '20% OFF • Free Delivery' : 'Currently Closed',
      imageUrl: resolveProductImageUrl(s.name, s.category, s.cover_image_url),
      isLiveShop: true,
    })),
    ...TEMPLATE_RESTAURANTS.filter(
      (tr) => !liveRestaurants.some((ls) => ls.slug === tr.slug),
    ).map((tr) => ({
      ...tr,
      isLiveShop: false,
    })),
  ];

  const TRENDING_CHIPS = [
    { label: 'Fresh Milk', query: 'milk' },
    { label: 'Aashirvaad Atta', query: 'rice' },
    { label: 'Farm Tomatoes', query: 'tomato' },
    { label: 'Fresh Curd', query: 'paneer' },
    { label: 'Onions', query: 'onion' },
    { label: 'Snacks & Chips', query: 'snacks' },
  ] as const;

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
      : [...extraLiveFlash, ...featuredFlashItems].slice(0, 8);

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
      : [...extraLiveBest, ...featuredBestsellerItems].slice(0, 6);

  return (
    <div className="pb-6">
      {!isCollectionsMode && !isSearchMode ? (
        <div className="-mx-4 -mt-5 bg-white px-4 pt-2.5 pb-6 sm:mx-0 sm:mt-0 sm:rounded-3xl sm:border sm:border-slate-200/80 sm:px-5 sm:pt-4">
          {/* Refined Compact Header */}
          <header className="space-y-2.5 pb-2.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setSwitcherOpen(true)}
                aria-label="Switch town"
                className="min-w-0 flex-1 text-left"
              >
                <div className="flex items-center gap-1.5">
                  <MapPin
                    className="h-4 w-4 shrink-0 text-[var(--oorulo-accent)]"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span className="truncate text-[15px] font-bold tracking-tight text-[var(--oorulo-primary)]">
                    {town.name}
                  </span>
                  <ChevronDown
                    className="h-3.5 w-3.5 shrink-0 text-[var(--oorulo-primary)]"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span className="ml-1 inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--oorulo-mint)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--oorulo-primary)]">
                    <Clock className="h-2.5 w-2.5" strokeWidth={2.2} aria-hidden="true" />
                    15m
                  </span>
                </div>
                <span className="mt-0.5 block truncate pl-5.5 text-xs font-normal text-slate-500">
                  {town.state ? `${town.name}, ${town.state}` : `Local stores in ${town.name}`}
                </span>
              </button>

              <div className="flex shrink-0 items-center gap-1.5">
                {capabilities.hasMultipleRoles ? (
                  <button
                    type="button"
                    onClick={openWorkspaceModal}
                    title="Switch role view"
                    className="inline-flex h-9 items-center gap-1 rounded-full border border-[var(--oorulo-mint-border)] bg-[var(--oorulo-mint)] px-2.5 text-[11px] font-semibold text-[var(--oorulo-primary)] transition-colors hover:bg-emerald-100"
                  >
                    <Layers className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span className="hidden sm:inline">View</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={openCollectionsView}
                  className="inline-flex h-9 items-center gap-1 rounded-full border border-slate-200/90 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <Tag className="h-3.5 w-3.5 text-[var(--oorulo-primary)]" strokeWidth={1.75} aria-hidden="true" />
                  Offers
                </button>

                <NotificationBell />

                <button
                  type="button"
                  onClick={() => navigate('/profile')}
                  aria-label="Account profile"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/90 bg-slate-50/80 text-slate-700 transition-colors hover:bg-slate-100"
                >
                  <User className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Refined Search Bar */}
            <div className="flex h-11 items-center gap-2 rounded-2xl border border-slate-200/90 bg-[var(--oorulo-surface-muted)] px-3 shadow-[var(--oorulo-shadow-sm)] transition-colors focus-within:border-[var(--oorulo-primary)] focus-within:bg-white">
              <Search className="h-4 w-4 shrink-0 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchInput}
                onChange={(e) => {
                  setActiveTileId(null);
                  setSearchInput(e.target.value);
                }}
                placeholder="Search milk, tomatoes, rice..."
                className="w-full bg-transparent text-[13px] font-medium text-slate-900 placeholder:text-slate-500 focus:outline-none sm:text-sm"
              />
              <span className="shrink-0 whitespace-nowrap rounded-md border border-[var(--oorulo-mint-border)] bg-white px-2 py-0.5 text-[10px] font-semibold text-[var(--oorulo-primary)]">
                10% OFF
              </span>
              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                aria-label="Toggle filters"
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                  showFilters
                    ? 'border-[var(--oorulo-primary)] bg-[var(--oorulo-mint)] text-[var(--oorulo-primary)]'
                    : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </header>

          {(bannersQuery.data ?? []).length > 0 ? (
            <div className="mt-3 flex snap-x snap-mandatory gap-2.5 overflow-x-auto pb-1">
              {(bannersQuery.data ?? []).map((banner) => (
                <button
                  key={banner.id}
                  type="button"
                  onClick={() => openBanner(banner)}
                  className="relative h-28 w-72 shrink-0 snap-start overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 text-left"
                >
                  <img
                    src={banner.image_url}
                    alt={banner.title}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-3 pt-6 pb-2 text-[11px] font-bold text-white">
                    {banner.title}
                  </span>
                </button>
              ))}
            </div>
          ) : null}

          {showFilters ? (
            <div className="mt-3">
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

          {/* Refined Mart vs Restaurants Segmented Control */}
          <div className="mt-1 grid h-11 grid-cols-2 gap-1 rounded-xl border border-slate-200/70 bg-slate-100/90 p-1">
            <button
              type="button"
              onClick={() => setHomeChannel('mart')}
              className={`flex h-full items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-all ${
                homeChannel === 'mart'
                  ? 'bg-white text-[var(--oorulo-primary)] shadow-[var(--oorulo-shadow-sm)]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShoppingBag className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="truncate">OoruLo Mart</span>
            </button>
            <button
              type="button"
              onClick={() => setHomeChannel('food')}
              className={`flex h-full items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-all ${
                homeChannel === 'food'
                  ? 'bg-white text-[var(--oorulo-primary)] shadow-[var(--oorulo-shadow-sm)]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UtensilsCrossed className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="truncate">Restaurants &amp; Food</span>
            </button>
          </div>

          {homeChannel === 'mart' ? (
            <>
          {/* Refined Hero Banner */}
          <section className="mt-4">
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#115e2f] via-[#14743b] to-[#198f49] p-4 text-white shadow-[var(--oorulo-shadow-md)] sm:p-5">
              <div className="flex items-center justify-between gap-3">
                <div className="max-w-[60%] space-y-2">
                  <h1 className="text-lg font-extrabold leading-[1.18] tracking-tight sm:text-xl">
                    FARM-FRESH IN 15 MINS
                  </h1>
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-emerald-50 sm:text-sm">
                      Up to 50% OFF • Fruits &amp; Veggies
                    </p>
                    <p className="text-[11px] font-normal text-emerald-100/85">
                      Direct from local ooru farms
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openCollectionsView}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-bold text-[var(--oorulo-primary)] shadow-xs transition-colors hover:bg-emerald-50"
                  >
                    Shop Now <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>

                <img
                  src={GROCERY_HERO_IMAGES.promoVeg}
                  alt="Fresh farm harvest bowl"
                  className="-mr-1 h-24 w-32 shrink-0 object-contain drop-shadow-md sm:mr-0 sm:h-28 sm:w-40"
                />
              </div>

              <div className="mt-3.5 flex items-center justify-center gap-1.5" aria-hidden="true">
                <span className="h-1.5 w-4 rounded-full bg-white" />
                <span className="h-1.5 w-1.5 rounded-full bg-white/40" />
                <span className="h-1.5 w-1.5 rounded-full bg-white/40" />
                <span className="h-1.5 w-1.5 rounded-full bg-white/40" />
              </div>
            </div>
          </section>

          {/* Standardized Category Grid */}
          <section aria-label="All grocery categories" className="mt-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold tracking-tight text-slate-900">
                Shop by Category
              </h2>
              <button
                type="button"
                onClick={() => openCategoryItems('all')}
                className="inline-flex items-center gap-0.5 text-xs font-semibold text-[var(--oorulo-primary)] hover:underline"
              >
                Browse All <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
            <div className="grid grid-cols-4 gap-x-2.5 gap-y-4 sm:gap-x-3.5">
              {MART_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => openCategoryItems(cat.id)}
                  className="group flex flex-col items-center text-center focus:outline-none"
                >
                  <div className="aspect-square w-full overflow-hidden rounded-2xl border border-slate-200/70 bg-slate-50/70 transition-colors group-hover:border-[var(--oorulo-primary)]">
                    <img
                      src={cat.imageUrl}
                      alt={cat.label}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <span className="mt-1.5 line-clamp-2 min-h-[1.75rem] w-full text-[11px] font-semibold leading-[1.25] text-slate-800">
                    {cat.label}
                  </span>
                </button>
              ))}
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

            </>
          ) : null}

          {/* RESTAURANTS & HOT FOOD SECTION (shown on both Main Mart Home & Restaurants tab) */}
          <section aria-label="Local restaurants" className="mt-6 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-extrabold tracking-wider text-[#144d29] uppercase">
                  FRESH FOOD • PARTNER RESTAURANTS
                </p>
                <h2 className="text-base font-extrabold text-slate-900">
                  Order Hot Food in {town.name}
                </h2>
              </div>
              <Link
                to="/seller"
                className="rounded-full border border-emerald-200 bg-[#e6f6ec] px-3 py-1 text-[11px] font-extrabold text-[#144d29] hover:bg-emerald-100"
              >
                + Restaurant Partner
              </Link>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {restaurantCards.map((rest) => (
                <Link
                  key={rest.id}
                  to={
                    rest.isLiveShop
                      ? `/t/${town.slug}/shop/${rest.slug}`
                      : `/restaurant/${rest.slug}`
                  }
                  className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-2xs transition hover:border-[#144d29] hover:shadow-sm"
                >
                  <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                    <img
                      src={rest.imageUrl}
                      alt={rest.name}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute right-1 bottom-1 left-1 rounded bg-black/70 px-1 py-0.5 text-center text-[9px] font-extrabold text-white">
                      {rest.etaMins} MINS
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <h3 className="truncate text-sm font-extrabold text-slate-900">
                        {rest.name}
                      </h3>
                      <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-[#16a34a] px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                        {rest.rating.toFixed(1)} <Star className="h-2.5 w-2.5 fill-white" />
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-500">{rest.cuisine}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-[#e6f6ec] px-2 py-0.5 text-[10px] font-bold text-[#144d29]">
                        {rest.offerText}
                      </span>
                      {rest.pureVeg ? (
                        <span className="rounded-full border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          Pure Veg
                        </span>
                      ) : null}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </section>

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

      {/* Template G: Search Screen (?view=search) */}
      {isSearchMode ? (
        <div className="-mx-4 -mt-5 min-h-[calc(100dvh-5rem)] bg-white pb-20 sm:mx-0 sm:mt-0 sm:rounded-3xl sm:border sm:border-slate-100">
          <header className="border-b border-slate-100 px-4 pt-3 pb-3">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={clearViewMode}
                aria-label="Back to store home"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100"
              >
                <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              </button>

              <div className="flex h-11 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 focus-within:border-[#144d29] focus-within:bg-white">
                <Search className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchInput}
                  onChange={(e) => {
                    setActiveTileId(null);
                    setSearchInput(e.target.value);
                  }}
                  placeholder="Search tomatoes, milk, rice..."
                  className="w-full bg-transparent text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
                {searchInput ? (
                  <button
                    type="button"
                    onClick={() => setSearchInput('')}
                    aria-label="Clear search"
                    className="rounded-full bg-slate-200 p-0.5 text-slate-600 hover:bg-slate-300"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null}
                <Mic className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              </div>
            </div>

            <p className="mt-2 pl-11 text-[11px] font-medium text-slate-600">
              Delivery in <span className="font-extrabold text-[#144d29]">15 MINS</span> •{' '}
              <MapPin className="inline h-3 w-3 text-[#16a34a]" aria-hidden="true" /> {town.name}
            </p>
          </header>

          {/* Trending Chips */}
          <div className="border-b border-slate-100 px-4 py-3.5">
            <p className="flex items-center gap-1 text-[11px] font-extrabold tracking-wider text-slate-900 uppercase">
              TRENDING IN {town.name.toUpperCase()}
              <Flame className="h-3.5 w-3.5 fill-orange-500 text-orange-500" aria-hidden="true" />
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {TRENDING_CHIPS.map((chip) => {
                const active = normalizedSearch === chip.query;
                return (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => setSearchInput(active ? '' : chip.query)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                      active
                        ? 'border-[#16a34a] bg-[#e6f6ec] text-[#144d29]'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-300'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search Suggestions Vertical List */}
          <div className="space-y-2.5 px-4 pt-4">
            <p className="text-[11px] font-extrabold tracking-wider text-slate-700 uppercase">
              {normalizedSearch
                ? `SUGGESTIONS FOR '${normalizedSearch.toUpperCase()}' • ${listings.length} items found`
                : `POPULAR ITEMS IN ${town.name.toUpperCase()} • ${listings.length} items`}
            </p>

            {listings.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center">
                <ShoppingBag className="mx-auto h-9 w-9 text-slate-300" aria-hidden="true" />
                <p className="mt-2 text-sm font-bold text-slate-800">No matching groceries found</p>
                <p className="mt-1 text-xs text-slate-500">
                  Try searching tomato, onion, banana, milk, or rice.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {listings.map((item) => {
                  const outOfStock = item.listing_type === 'PRODUCT' && item.stock_qty <= 0;
                  const disabled = !item.shop_is_open || outOfStock;
                  const discountPct =
                    item.mrp_paise && item.mrp_paise > item.price_paise
                      ? Math.round(((item.mrp_paise - item.price_paise) / item.mrp_paise) * 100)
                      : 0;
                  const imgUrl = resolveProductImageUrl(item.title, item.category, item.image_url);
                  const spec = templateSpecMap.get(item.id);

                  return (
                    <article
                      key={`search-${item.id}`}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-2xs"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setDetailItem(item)}
                          className="relative flex h-18 w-18 shrink-0 items-center justify-center rounded-xl bg-slate-50 p-1"
                        >
                          {spec?.badgeText || discountPct > 0 ? (
                            <span
                              className={`absolute top-1 left-1 rounded px-1 py-0.5 text-[8px] font-extrabold text-white ${
                                spec?.badgeTone === 'orange' ? 'bg-[#f97316]' : 'bg-[#16a34a]'
                              }`}
                            >
                              {spec?.badgeText ?? `${discountPct}% OFF`}
                            </span>
                          ) : null}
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
                            className="block w-full truncate text-left text-sm font-extrabold text-slate-900"
                          >
                            {item.title}
                          </button>
                          <p className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-slate-500">
                            <span>{item.unit_label}</span>
                            <span>•</span>
                            <span className="font-bold text-slate-700">4.7</span>
                            <Star className="h-3 w-3 fill-[#16a34a] text-[#16a34a]" />
                            <span>• 15 MINS</span>
                          </p>
                          <div className="mt-1 flex items-baseline gap-1.5">
                            <span className="text-sm font-extrabold text-slate-900">
                              {formatPaiseToInr(item.price_paise)}
                            </span>
                            {item.mrp_paise && item.mrp_paise > item.price_paise ? (
                              <span className="text-[11px] text-slate-400 line-through">
                                {formatPaiseToInr(item.mrp_paise)}
                              </span>
                            ) : null}
                          </div>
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
            )}
          </div>

          {normalizedSearch.length >= 2 ? (
            <div className="space-y-2.5 px-4 pt-4">
              {(fuzzySearchQuery.data ?? []).filter(
                (r) => !liveByNormalizedTitle.has(r.title.trim().toLowerCase()),
              ).length > 0 ? (
                <>
                  <p className="text-[11px] font-extrabold tracking-wider text-slate-700 uppercase">
                    Also in our catalog • fuzzy &amp; Telugu matches
                  </p>
                  <div className="space-y-2">
                    {(fuzzySearchQuery.data ?? [])
                      .filter((r) => !liveByNormalizedTitle.has(r.title.trim().toLowerCase()))
                      .map((result) => {
                        const liveMatch =
                          liveListings.find((l) => l.id === result.listing_id) ?? null;
                        return (
                          <div
                            key={result.variant_id}
                            className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-2.5"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                              <img
                                src={resolveProductImageUrl(
                                  result.title,
                                  result.category,
                                  result.image_url,
                                )}
                                alt={result.title}
                                loading="lazy"
                                className="h-14 w-14 shrink-0 rounded-xl bg-slate-50 object-contain p-1"
                              />
                              <div className="min-w-0">
                                <p className="truncate text-sm font-extrabold text-slate-900">
                                  {result.title}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {result.brand ? `${result.brand} • ` : ''}
                                  {result.unit_label}
                                </p>
                                <p className="mt-0.5 text-sm font-extrabold text-slate-900">
                                  {formatPaiseToInr(result.selling_price_paise)}
                                  {result.mrp_paise && result.mrp_paise > result.selling_price_paise ? (
                                    <span className="ml-1.5 text-[11px] font-normal text-slate-400 line-through">
                                      {formatPaiseToInr(result.mrp_paise)}
                                    </span>
                                  ) : null}
                                </p>
                              </div>
                            </div>
                            {liveMatch ? (
                              <CartItemAction
                                shop={toCartShopMeta(liveMatch)}
                                item={toCartItemPayload(liveMatch)}
                                disabled={!liveMatch.shop_is_open || result.available_qty <= 0}
                                onShopConflict={(existingShopName) =>
                                  setConflictPrompt({
                                    existingShopName,
                                    pendingShop: toCartShopMeta(liveMatch),
                                    pendingItem: toCartItemPayload(liveMatch),
                                  })
                                }
                                compact
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() => void requestMissingItem(result.title)}
                                className="shrink-0 rounded-xl border border-[#144d29] px-2.5 py-1.5 text-[10px] font-bold text-[#144d29]"
                              >
                                Request
                              </button>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-slate-800">
                    Can&apos;t find &ldquo;{normalizedSearch}&rdquo;?
                  </p>
                  <p className="text-[10px] text-slate-500">
                    Ask us to source it. The store team is alerted immediately.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void requestMissingItem(normalizedSearch)}
                  className="shrink-0 rounded-xl bg-[#144d29] px-3 py-1.5 text-[11px] font-bold text-white"
                >
                  Request this item
                </button>
              </div>
              {requestStatus ? (
                <p className="text-[11px] font-semibold text-emerald-700">{requestStatus}</p>
              ) : null}
            </div>
          ) : null}

          {cartTotals.itemCount > 0 ? (
            <div className="fixed right-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-0 z-30 flex justify-center px-4 pointer-events-none">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="pointer-events-auto inline-flex h-10 items-center gap-2 rounded-full bg-[var(--oorulo-primary)] px-5 text-xs font-bold text-white shadow-[var(--oorulo-shadow-md)] transition-colors hover:bg-[var(--oorulo-primary-hover)]"
              >
                <span>
                  {cartTotals.itemCount} {cartTotals.itemCount === 1 ? 'item' : 'items'} •{' '}
                  {formatPaiseToInr(cartTotals.subtotalPaise)} • View Cart
                </span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Template E: Categories Split-Pane (?view=collections) */}
      {isCollectionsMode ? (
        <div className="-mx-4 -mt-5 flex min-h-[calc(100dvh-5rem)] flex-col bg-white sm:mx-0 sm:mt-0 sm:rounded-3xl sm:border sm:border-slate-100">
          {/* Header */}
          <header className="space-y-2.5 border-b border-slate-100 px-4 pt-3 pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={clearViewMode}
                  aria-label="Back to home"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100"
                >
                  <ArrowLeft className="h-5 w-5" aria-hidden="true" />
                </button>
                <div>
                  <h1 className="text-base font-extrabold text-[#144d29]">
                    {activeSidebarObj?.id === 'all' ? 'Fruits & Vegetables' : activeSidebarObj?.label}
                  </h1>
                  <p className="text-[11px] font-bold text-[#16a34a]">
                    15 MINS • <span className="font-medium text-slate-500">{town.name}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setSearchParams((prev) => {
                      const next = new URLSearchParams(prev);
                      next.set('view', 'search');
                      return next;
                    })
                  }
                  aria-label="Search"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowFilters((v) => !v)}
                  aria-label="Toggle filters"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/profile')}
                  aria-label="Account"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  <User className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3">
              <Search className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => {
                  setActiveTileId(null);
                  setSearchInput(e.target.value);
                }}
                placeholder={`Search within ${activeSidebarObj?.label ?? 'Categories'}`}
                className="w-full bg-transparent text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              <Mic className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            </div>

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
          </header>

          {/* Split-Pane Body */}
          <div className="grid flex-1 grid-cols-[78px_1fr] bg-[#f8fbf9]">
            {/* Left Vertical All-Categories Navigation Rail */}
            <aside className="max-h-[calc(100dvh-11rem)] overflow-y-auto border-r border-slate-100 bg-white py-2 no-scrollbar">
              {SIDEBAR_SUBCATEGORIES.map((sub) => {
                const active = sidebarFilter === sub.id;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => openCategoryItems(sub.id)}
                    className={`relative flex w-full flex-col items-center gap-1 px-1.5 py-2.5 text-center transition ${
                      active ? 'bg-[#e6f6ec]/60' : 'hover:bg-slate-50'
                    }`}
                  >
                    {active ? (
                      <span className="absolute top-2 bottom-2 left-0 w-1 rounded-r-full bg-[#144d29]" />
                    ) : null}
                    <div className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border border-slate-100 bg-slate-50 p-1">
                      <img
                        src={sub.imageUrl}
                        alt={sub.label}
                        className="h-full w-full object-contain"
                      />
                    </div>
                    <span
                      className={`text-[10px] leading-tight ${
                        active ? 'font-extrabold text-[#144d29]' : 'font-semibold text-slate-600'
                      }`}
                    >
                      {sub.label}
                    </span>
                  </button>
                );
              })}
            </aside>

            {/* Right 2-Column Product Grid */}
            <div className="p-2.5 pb-20">
              <div className="mb-2.5 flex items-center justify-between px-0.5">
                <h2 className="text-xs font-extrabold text-slate-900">
                  {activeSidebarObj?.id === 'all' ? 'All Groceries' : activeSidebarObj?.label}{' '}
                  <span className="font-medium text-slate-500">
                    ({splitPaneListings.length} items)
                  </span>
                </h2>

                <select
                  aria-label="Sort products"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 focus:outline-none"
                >
                  <option value="popular">Sort: Popular</option>
                  <option value="price-asc">Price: Low</option>
                  <option value="discount">Top Discount</option>
                </select>
              </div>

              {splitPaneListings.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
                  <ShoppingBag className="mx-auto h-8 w-8 text-slate-300" aria-hidden="true" />
                  <p className="mt-2 text-xs font-bold text-slate-800">No items in this section</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {splitPaneListings.map((item) => {
                    const outOfStock = item.listing_type === 'PRODUCT' && item.stock_qty <= 0;
                    const disabled = !item.shop_is_open || outOfStock;
                    const discountPct =
                      item.mrp_paise && item.mrp_paise > item.price_paise
                        ? Math.round(((item.mrp_paise - item.price_paise) / item.mrp_paise) * 100)
                        : 0;
                    const imgUrl = resolveProductImageUrl(item.title, item.category, item.image_url);
                    const spec = templateSpecMap.get(item.id);

                    return (
                      <article
                        key={`cat-${item.id}`}
                        className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-2"
                      >
                        <div>
                          <div className="mb-1 flex items-center justify-between">
                            {spec?.badgeText ? (
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold ${
                                  spec.badgeTone === 'orange'
                                    ? 'bg-orange-100 text-orange-800'
                                    : 'bg-[#e6f6ec] text-[#144d29]'
                                }`}
                              >
                                {spec.badgeText}
                              </span>
                            ) : discountPct > 0 ? (
                              <span className="rounded bg-[#e6f6ec] px-1.5 py-0.5 text-[9px] font-extrabold text-[#144d29]">
                                {discountPct}% OFF
                              </span>
                            ) : (
                              <span className="rounded bg-[#e6f6ec] px-1.5 py-0.5 text-[9px] font-extrabold text-[#144d29]">
                                Farm Fresh
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => setDetailItem(item)}
                            className="flex h-20 w-full items-center justify-center rounded-xl bg-white p-1"
                          >
                            <img
                              src={imgUrl}
                              alt={item.title}
                              loading="lazy"
                              className="max-h-18 w-auto object-contain"
                            />
                          </button>

                          <button
                            type="button"
                            onClick={() => setDetailItem(item)}
                            className="mt-1 block w-full text-left"
                          >
                            <h3 className="line-clamp-1 text-xs font-extrabold text-slate-900">
                              {item.title}
                            </h3>
                          </button>
                          <p className="truncate text-[10px] text-slate-500">{item.unit_label}</p>
                        </div>

                        <div className="mt-2 flex items-end justify-between gap-1">
                          <div>
                            <span className="block text-xs font-extrabold text-slate-900">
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
              )}
            </div>
          </div>

          {cartTotals.itemCount > 0 ? (
            <div className="sticky bottom-16 z-20 flex items-center justify-between border-t border-slate-200 bg-white px-4 py-2.5">
              <span className="text-xs font-extrabold text-slate-900">
                {cartTotals.itemCount} {cartTotals.itemCount === 1 ? 'item' : 'items'} •{' '}
                {formatPaiseToInr(cartTotals.subtotalPaise)}
              </span>
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="inline-flex items-center gap-1 rounded-xl bg-[#144d29] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#0f3d20]"
              >
                View Cart <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Home Filter Results Section (only when searching/filtering directly on Home) */}
      {showCollectionsSection ? (
      <section className="mt-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Filtered Results
              <span className="ml-2 text-xs font-medium text-slate-500">
                ({listings.length} items)
              </span>
            </h2>
          </div>

          <button
            type="button"
            onClick={() => {
              setActiveTileId(null);
              setSearchInput('');
              onSelectCategory('All');
            }}
            className="text-xs font-bold text-[#144d29] hover:underline"
          >
            Clear filter
          </button>
        </div>

        {listingsQuery.isLoading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-44 animate-pulse rounded-2xl bg-slate-100" />
            ))}
          </div>
        ) : listings.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
            <ShoppingBag className="mx-auto h-9 w-9 text-slate-300" aria-hidden="true" />
            <p className="mt-2 text-sm font-semibold text-slate-800">
              No matching listings within {formatMetersToKm(radiusMeters)}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {listings.map((item) => {
              const outOfStock = item.listing_type === 'PRODUCT' && item.stock_qty <= 0;
              const disabled = !item.shop_is_open || outOfStock;
              const imgUrl = resolveProductImageUrl(item.title, item.category, item.image_url);

              return (
                <article
                  key={`filtered-${item.id}`}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-2.5"
                >
                  <div>
                    <button
                      type="button"
                      onClick={() => setDetailItem(item)}
                      className="flex h-20 w-full items-center justify-center rounded-xl bg-white p-1"
                    >
                      <img
                        src={imgUrl}
                        alt={item.title}
                        loading="lazy"
                        className="max-h-18 w-auto object-contain"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailItem(item)}
                      className="mt-1 block w-full text-left"
                    >
                      <h3 className="line-clamp-1 text-xs font-extrabold text-slate-900">
                        {item.title}
                      </h3>
                    </button>
                    <p className="text-[10px] text-slate-500">{item.unit_label}</p>
                  </div>

                  <div className="mt-2 flex items-end justify-between gap-1">
                    <span className="text-xs font-extrabold text-slate-900">
                      {formatPaiseToInr(item.price_paise)}
                    </span>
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
