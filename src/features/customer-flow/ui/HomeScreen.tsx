import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Heart, LayoutGrid, Percent, ShoppingBasket, UtensilsCrossed } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';
import type { NearbyListing } from '@/entities/listing';
import type { Town } from '@/entities/town';
import { useAuth } from '@/features/auth';
import { useCartStore, type ShopConflictPrompt } from '@/features/cart';
import { useTownContext } from '@/features/town-discovery';
import { orderRepository } from '@/shared/config/container';
import { formatPaiseToInr } from '@/shared/lib/format';
import { formatPaymentMethodsLabel, usePlatformConfig } from '@/shared/lib/platformConfig';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import { ProductRowSkeleton } from '@/shared/ui/Skeleton';
import { bannerOffers, useLiveOffers } from '@/features/offers';
import { useStorefrontCategories } from '../model/useStorefrontCategories';
import { useServiceHours } from '../model/useServiceHours';
import { PARTNER_LABEL, useFoodCatalog, type PartnerService } from '../model/useFoodCatalog';
import { useHomeVisuals } from '../model/useHomeVisuals';
import { useStorefront } from '../model/useStorefront';
import {
  DairyEggsArt,
  DrinksArt,
  FoodTileArt,
  GenericProductArt,
  IceCreamArt,
  OilMasalaArt,
  RiceDalArt,
  SnacksArt,
  SweetsArt,
  VegFruitsArt,
} from './HomeArt';
import { HomeLoadScreen } from './HomeLoadScreen';
import {
  AddControl,
  buildConflictPrompt,
  CartConflictGate,
  CartSummaryBar,
  CustomerScreen,
  EmptyState,
  InfoStrip,
  ProductPhoto,
  ProductRow,
  SectionTitle,
  StoreHeader,
} from './kit';

interface TileVisual {
  readonly bg: string;
  readonly Art: () => ReactElement;
}

const CATEGORY_VISUALS: Record<string, TileVisual> = {
  'veg-fruits': { bg: 'bg-[#D9EFE9]', Art: VegFruitsArt },
  'rice-dal': { bg: 'bg-[#FFEBC2]', Art: RiceDalArt },
  'oil-masala': { bg: 'bg-[#FFE0D3]', Art: OilMasalaArt },
  'dairy-eggs': { bg: 'bg-[#E9E1F7]', Art: DairyEggsArt },
  snacks: { bg: 'bg-[#FFE2D6]', Art: SnacksArt },
  drinks: { bg: 'bg-[#FFEBB9]', Art: DrinksArt },
  sweets: { bg: 'bg-[#F6D3CF]', Art: SweetsArt },
  'ice-cream': { bg: 'bg-[#FBD6E4]', Art: IceCreamArt },
};

export function HomeScreen({ town }: { readonly town: Town }) {
  const categories = useStorefrontCategories();
  const homeVisuals = useHomeVisuals();
  const navigate = useNavigate();
  const { deliveryPin, areaChecked } = useTownContext();
  const { user } = useAuth();
  const store = useStorefront(town);
  const platformConfig = usePlatformConfig();
  const [conflict, setConflict] = useState<ShopConflictPrompt | null>(null);

  const base = `/t/${town.slug}`;
  const savings = useMemo(() => {
    const rows = store.savings.length > 0 ? store.savings : store.listings;
    return rows.slice(0, 4);
  }, [store.savings, store.listings]);

  const servicesQuery = useQuery({
    queryKey: ['home', 'services-enabled'],
    enabled: isSupabaseConfigured(),
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await getSupabaseClient().from('services').select('slug, is_enabled_globally');
      return (data ?? []) as Array<{ slug: string; is_enabled_globally: boolean }>;
    },
  });
  const serviceOn = (slug: string): boolean => {
    const row = servicesQuery.data?.find((svc) => svc.slug === slug);
    return row ? row.is_enabled_globally : true;
  };
  const partnerCatalog = useFoodCatalog(town);
  const partnerServices = (['pharmacy', 'electronics', 'home_services'] as const).filter(
    (svc: PartnerService) =>
      serviceOn(svc) && partnerCatalog.partners.some((entry) => entry.service === svc),
  );
  const groceryOn = serviceOn('grocery');
  const foodOn = serviceOn('food');
  const restaurants = partnerCatalog.partners.filter((entry) => entry.service === 'food').slice(0, 6);
  const foodPhoto =
    restaurants
      .map((entry) => entry.shop.cover_image_url ?? entry.dishes.find((dish) => dish.image_url)?.image_url)
      .find((url): url is string => Boolean(url)) ?? null;

  const newest = useMemo(() => {
    const savingsIds = new Set(savings.map((item) => item.id));
    return [...store.grocery]
      .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
      .filter((item) => !savingsIds.has(item.id))
      .slice(0, 6);
  }, [store.grocery, savings]);

  const banners = bannerOffers(useLiveOffers(town.id));

  const hours = useServiceHours();
  const closed = (store.hub ? !store.hub.is_open : false) || !hours.open;

  if (store.isLoading) {
    return <HomeLoadScreen />;
  }

  return (
    <CustomerScreen>
      <StoreHeader
        town={town}
        hoursLabel={closed ? 'Closed' : store.hoursLabel}
        placeLabel={
          deliveryPin
            ? (deliveryPin.label ?? `a place in ${town.name}`)
            : areaChecked === false
              ? 'Tap to check delivery'
              : null
        }
        onLocationClick={() => navigate('/location')}
        onSearch={() => navigate(`${base}?view=search`)}
      />

      <div className="flex flex-col gap-5 px-4 pt-2 pb-4 md:gap-8 md:px-0 md:py-6">
        {categories.length > 0 ? (
          <nav
            aria-label="Categories"
            className="no-scrollbar sticky top-0 z-20 -mx-4 -mt-2 flex gap-2.5 overflow-x-auto bg-white/95 px-4 py-2.5 shadow-[0_6px_16px_rgba(75,31,168,0.06)] backdrop-blur md:hidden"
          >
            <button
              type="button"
              onClick={() => navigate(`${base}?view=category&cat=all`)}
              className="h-9 shrink-0 rounded-full bg-brand px-5 text-[13px] font-extrabold text-white"
            >
              All
            </button>
            {categories.map((cat) => {
              const visual = CATEGORY_VISUALS[cat.id];
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => navigate(`${base}?view=category&cat=${cat.id}`)}
                  className={`h-9 shrink-0 rounded-full px-4 text-[13px] font-bold whitespace-nowrap text-ink ${visual?.bg ?? 'bg-[#EEE7FC]'}`}
                >
                  {cat.label}
                </button>
              );
            })}
          </nav>
        ) : null}

        <HeroCarousel
          banners={banners}
          onBanner={(banner) => {
            if (banner.link_url?.startsWith('?')) navigate(`${base}${banner.link_url}`);
            else if (banner.link_url?.startsWith('/')) navigate(banner.link_url);
            else if (banner.link_url) window.open(banner.link_url, '_blank', 'noopener');
          }}
        >
          <div className="relative z-10 max-w-[58%]">
            <p className="text-[12px] font-bold text-brand md:text-lg">Fresh Groceries. Tasty Food.</p>
            <h2 className="mt-1.5 text-[24px] leading-[1.1] font-extrabold tracking-tight text-[#2B0A5C] md:text-6xl">
              Delivered
              <br />
              with <span className="text-[#E8325F]">Love</span>{' '}
              <Heart className="inline h-6 w-6 -translate-y-0.5 text-[#E8325F] md:h-10 md:w-10" aria-hidden="true" />
            </h2>
            <button
              type="button"
              onClick={() => navigate(`${base}?view=category&cat=all`)}
              className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-brand px-5 text-[13px] font-extrabold text-white shadow-md transition hover:opacity-90"
            >
              Shop Now
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <img
            src={homeVisuals.hero ?? '/images/grocery/welcome-basket.webp'}
            alt=""
            className={`pointer-events-none absolute -right-4 bottom-0 h-[96%] w-auto max-w-[58%] object-contain md:right-6 ${homeVisuals.hero ? '' : 'mix-blend-multiply'}`}
          />
        </HeroCarousel>

        <InfoStrip>
          {formatPaiseToInr(store.deliveryFeePaise)} delivery · {formatPaymentMethodsLabel(platformConfig)} · Min order{' '}
          {formatPaiseToInr(store.minOrderPaise)}
        </InfoStrip>

        {closed ? (
          <div className="rounded-[14px] border border-warn-bg bg-warn-bg px-3 py-2.5 text-center text-[12px] font-extrabold text-warn-ink">
            The store is closed now. You can browse, and ordering opens at {store.opensAtLabel}.
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3 md:gap-5">
          {groceryOn ? (
            <ServiceBox
              title="Grocery"
              subtitle="Daily Essentials"
              onClick={() => navigate(`${base}?view=category&cat=all`)}
              className="border-[#D8C8F6] bg-gradient-to-br from-[#EEE6FD] to-[#DDF1E8]"
              media={
                <img
                  src={homeVisuals.grocery ?? '/images/grocery/cat-fruits-veggies.webp'}
                  alt=""
                  className="h-full w-full rounded-2xl object-cover"
                />
              }
            />
          ) : null}
          {foodOn ? (
            <ServiceBox
              title="Food"
              subtitle="From Local Restaurants"
              onClick={() => navigate(`${base}?view=food`)}
              className="border-[#F6BBA6] bg-gradient-to-br from-[#FFE4D9] to-[#FFCDBE]"
              media={
                (homeVisuals.food ?? foodPhoto) ? (
                  <img src={homeVisuals.food ?? foodPhoto ?? ''} alt="" className="h-full w-full rounded-2xl object-cover" />
                ) : (
                  <FoodTileArt />
                )
              }
            />
          ) : null}
        </div>
        {partnerServices.length > 0 ? (
          <div className="grid grid-cols-2 gap-3">
            {partnerServices.map((svc) => (
              <button
                key={svc}
                type="button"
                onClick={() => navigate(`${base}?view=partners&service=${svc}`)}
                className="flex h-[72px] min-w-0 flex-col justify-center rounded-[18px] bg-tint p-3 text-left text-ink transition hover:shadow-md"
              >
                <b className="block text-[15px] font-bold">{PARTNER_LABEL[svc]}</b>
                <span className="text-[11px] text-muted">
                  {partnerCatalog.partners.filter((entry) => entry.service === svc).length} shops
                </span>
              </button>
            ))}
          </div>
        ) : null}

        {user ? <RepeatLastOrderCard town={town} userId={user.id} /> : null}

        {categories.length > 0 ? (
          <section className="space-y-3">
            <HomeSectionHead
              icon={<LayoutGrid className="h-5 w-5" aria-hidden="true" />}
              title="Shop by Category"
              onSeeAll={() => navigate(`${base}?view=category&cat=all`)}
            />
            <div className="grid grid-cols-4 gap-x-2.5 gap-y-3.5 md:grid-cols-6 md:gap-x-4 lg:grid-cols-8">
              {categories.map((cat) => {
                const Art = (CATEGORY_VISUALS[cat.id] ?? { Art: GenericProductArt }).Art;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => navigate(`${base}?view=category&cat=${cat.id}`)}
                    className="group flex min-w-0 flex-col items-center gap-1.5 text-center"
                  >
                    <span
                      className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-[18px] bg-[#EEE9FB] transition group-hover:-translate-y-0.5 group-hover:shadow-md"
                    >
                      {cat.imageUrl ? (
                        <img src={cat.imageUrl} alt="" loading="lazy" className="h-full w-full object-contain p-2 mix-blend-multiply" />
                      ) : (
                        <span className="flex h-3/4 w-3/4 items-center justify-center">
                          <Art />
                        </span>
                      )}
                    </span>
                    <span className="line-clamp-2 min-h-8 text-[12px] leading-4 font-semibold text-ink">
                      {cat.label}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => navigate(`${base}?view=category&cat=all`)}
                className="group flex min-w-0 flex-col items-center gap-1.5 text-center"
              >
                <span className="flex aspect-square w-full items-center justify-center rounded-[18px] bg-[#E9E1F7] text-brand transition group-hover:-translate-y-0.5 group-hover:shadow-md">
                  <LayoutGrid className="h-9 w-9" aria-hidden="true" />
                </span>
                <span className="min-h-8 text-[12px] leading-4 font-semibold text-ink">See All</span>
              </button>
            </div>
          </section>
        ) : null}

        <section className="flex items-center gap-3 rounded-[22px] border border-[#F6C3CB] bg-gradient-to-r from-[#FFE6E8] to-[#FFD8DC] p-3.5 md:p-5">
          <span className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-2xl bg-[#EF4B5C] text-white md:h-16 md:w-16">
            <Percent className="h-6 w-6" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <b className="block text-[15px] leading-5 font-extrabold text-ink md:text-xl">Exciting Offers</b>
            <span className="block text-[11.5px] leading-4 text-muted md:text-sm">Save more on your orders</span>
          </span>
          <button
            type="button"
            onClick={() => navigate(`${base}?view=category&cat=all`)}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border-2 border-ink bg-white/60 px-3 text-[12px] font-extrabold text-ink transition hover:bg-white md:px-5 md:text-sm"
          >
            Explore Deals
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </section>

        <section className="space-y-3">
          <HomeSectionHead
            icon={<ShoppingBasket className="h-5 w-5" aria-hidden="true" />}
            title="Popular Groceries"
            onSeeAll={() => navigate(`${base}?view=category&cat=all`)}
          />

          {store.isLoading ? (
            <ProductRowSkeleton label="Loading popular groceries…" />
          ) : savings.length > 0 ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
              {savings.map((item) => (
                <SavingsCard
                  key={item.id}
                  item={item}
                  onOpen={() => navigate(`${base}?view=product&id=${item.id}`)}
                  onConflict={(name) => setConflict(buildConflictPrompt(item, name))}
                />
              ))}
            </div>
          ) : (
            <EmptyState
              title="The shelves are being stocked"
              body="Fresh grocery and food items will appear here as soon as the store adds them."
            />
          )}
        </section>

        {foodOn && restaurants.length > 0 ? (
          <section className="space-y-3">
            <HomeSectionHead
              icon={<UtensilsCrossed className="h-5 w-5" aria-hidden="true" />}
              title="Popular Restaurants"
              onSeeAll={() => navigate(`${base}?view=food`)}
            />
            <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0">
              {restaurants.map((restaurant) => {
                const photo =
                  restaurant.shop.cover_image_url ??
                  restaurant.dishes.find((dish) => dish.image_url)?.image_url ??
                  null;
                return (
                  <button
                    key={restaurant.shop.id}
                    type="button"
                    onClick={() => navigate(`/restaurant/${restaurant.shop.slug}`)}
                    className={`w-[200px] shrink-0 overflow-hidden rounded-[20px] border border-line bg-white text-left shadow-[0_4px_16px_rgba(75,31,168,0.07)] transition hover:shadow-md md:w-full ${
                      restaurant.open ? '' : 'opacity-75'
                    }`}
                  >
                    {photo ? (
                      <img src={photo} alt="" loading="lazy" className="h-[104px] w-full object-cover" />
                    ) : (
                      <span className="flex h-[104px] w-full items-center justify-center bg-food-bg">
                        <UtensilsCrossed className="h-8 w-8 text-food" aria-hidden="true" />
                      </span>
                    )}
                    <span className="block p-3">
                      <b className="block truncate text-[13px] font-bold text-ink">{restaurant.shop.name}</b>
                      <span className="mt-0.5 block truncate text-[11.5px] text-muted">
                        {restaurant.shop.description || restaurant.shop.category || 'Local restaurant'}
                      </span>
                      <span
                        className={`mt-1.5 inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-extrabold ${
                          restaurant.open ? 'bg-food-bg text-food' : 'bg-warn-bg text-warn-ink'
                        }`}
                      >
                        {restaurant.open ? 'Accepting orders' : (restaurant.closedNote ?? 'Closed')}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}

        {newest.length > 0 ? (
          <section className="space-y-2 md:space-y-3">
            <SectionTitle
              action={
                <button
                  type="button"
                  onClick={() => navigate(`${base}?view=category&cat=all`)}
                  className="text-[12px] font-extrabold text-brand hover:underline md:text-sm"
                >
                  See all
                </button>
              }
            >
              New in store
            </SectionTitle>
            <div className="rounded-2xl border border-line bg-white px-3 md:grid md:grid-cols-2 md:gap-3 md:border-0 md:bg-transparent md:px-0 lg:grid-cols-3">
              {newest.map((item) => (
                <ProductRow
                  key={item.id}
                  item={item}
                  onOpen={() => navigate(`${base}?view=product&id=${item.id}`)}
                  onConflict={(name) => setConflict(buildConflictPrompt(item, name))}
                />
              ))}
            </div>
          </section>
        ) : null}
      </div>

      <CartSummaryBar />

      <CartConflictGate prompt={conflict} onClose={() => setConflict(null)} />
    </CustomerScreen>
  );
}

function HeroCarousel({
  banners,
  onBanner,
  children,
}: {
  readonly banners: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly image_url: string | null;
    readonly link_url: string | null;
  }>;
  readonly onBanner: (banner: { readonly link_url: string | null }) => void;
  readonly children: ReactElement | ReactElement[];
}) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const total = banners.length + 1;

  useEffect(() => {
    if (total < 2) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const timer = window.setInterval(() => {
      const el = track.current;
      if (!el) return;
      const next = Math.round(el.scrollLeft / el.clientWidth + 1) % total;
      el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' });
    }, 4500);
    return () => window.clearInterval(timer);
  }, [total]);

  return (
    <div className="relative">
      <div
        ref={track}
        onScroll={(event) => {
          const el = event.currentTarget;
          setIndex(Math.round(el.scrollLeft / Math.max(el.clientWidth, 1)));
        }}
        className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto rounded-[26px]"
        aria-roledescription="carousel"
        aria-label="Highlights"
      >
        <section className="relative min-h-[176px] w-full shrink-0 snap-center overflow-hidden bg-gradient-to-br from-[#EBDFFC] via-[#DCC8F7] to-[#C7A9F0] p-5 md:min-h-[260px] md:p-10">
          {children}
        </section>
        {banners.map((banner) => (
          <button
            key={banner.id}
            type="button"
            onClick={() => onBanner(banner)}
            aria-label={banner.title}
            className="relative min-h-[176px] w-full shrink-0 snap-center overflow-hidden bg-[#EBDFFC] md:min-h-[260px]"
          >
            <img src={banner.image_url ?? ''} alt={banner.title} className="absolute inset-0 h-full w-full object-cover" />
          </button>
        ))}
      </div>
      {total > 1 ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-2.5 flex justify-center gap-1.5">
          {Array.from({ length: total }, (_, i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all ${i === index ? 'w-5 bg-brand' : 'w-1.5 bg-brand/30'}`}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ServiceBox({
  title,
  subtitle,
  media,
  onClick,
  className,
}: {
  readonly title: string;
  readonly subtitle: string;
  readonly media: ReactElement;
  readonly onClick: () => void;
  readonly className: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-[132px] min-w-0 items-stretch gap-2 overflow-hidden rounded-[22px] border p-2.5 text-left text-ink transition hover:shadow-md md:h-[170px] md:gap-4 md:p-4 ${className}`}
    >
      <span className="flex w-[46%] shrink-0 items-center justify-center overflow-hidden">{media}</span>
      <span className="flex min-w-0 flex-1 flex-col justify-between py-1">
        <span>
          <b className="block text-[16px] leading-5 font-extrabold md:text-2xl">{title}</b>
          <span className="mt-0.5 block text-[11.5px] leading-4 text-muted md:text-sm">{subtitle}</span>
        </span>
        <span className="flex h-8 w-8 items-center justify-center self-end rounded-full bg-white shadow-sm">
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </span>
      </span>
    </button>
  );
}

function HomeSectionHead({
  icon,
  title,
  onSeeAll,
}: {
  readonly icon: ReactElement;
  readonly title: string;
  readonly onSeeAll: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-[17px] leading-6 font-extrabold tracking-tight text-ink md:text-2xl">
        <span className="text-brand">{icon}</span>
        {title}
      </h2>
      <button
        type="button"
        onClick={onSeeAll}
        className="inline-flex items-center gap-1 text-[13px] font-bold text-brand hover:underline"
      >
        See all
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

function SavingsCard({
  item,
  onOpen,
  onConflict,
}: {
  readonly item: NearbyListing;
  readonly onOpen: () => void;
  readonly onConflict: (existingShopName: string) => void;
}) {
  const hasDiscount = item.mrp_paise !== null && item.mrp_paise > item.price_paise;
  const savingPaise = hasDiscount ? (item.mrp_paise ?? 0) - item.price_paise : 0;

  return (
    <article className="flex w-full min-w-0 flex-col gap-1.5 rounded-[20px] border border-line bg-white p-2.5 shadow-[0_4px_16px_rgba(75,31,168,0.07)] transition hover:shadow-md md:w-full md:p-3.5">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${item.title}`}
        className="relative flex h-[118px] w-full items-center justify-center overflow-hidden rounded-[14px] bg-[#FBF2EE] md:h-[130px]"
      >
        {hasDiscount ? (
          <span className="absolute top-1.5 left-1.5 z-10 rounded-lg bg-gold px-[7px] py-0.5 text-[10px] font-extrabold text-ink">
            SAVE {formatPaiseToInr(savingPaise)}
          </span>
        ) : null}
        <ProductPhoto item={item} className="h-full w-full" />
      </button>
      <b className="line-clamp-1 text-[13px] leading-5 font-bold text-ink">{item.title}</b>
      <span className="-mt-1 text-[11.5px] text-muted">{item.unit_label}</span>
      <div className="mt-0.5 flex items-center justify-between gap-1">
        <span className="min-w-0 leading-tight">
          <b className="text-[15px] font-extrabold text-ink">{formatPaiseToInr(item.price_paise)}</b>
          {hasDiscount ? (
            <s className="ml-1 text-[11px] text-muted">{formatPaiseToInr(item.mrp_paise ?? 0)}</s>
          ) : null}
        </span>
        <AddControl item={item} variant="home" onConflict={onConflict} />
      </div>
    </article>
  );
}

function RepeatLastOrderCard({
  town,
  userId,
}: {
  readonly town: Town;
  readonly userId: string;
}) {
  const navigate = useNavigate();
  const replaceCartWithItem = useCartStore((state) => state.replaceCartWithItem);
  const addItem = useCartStore((state) => state.addItem);

  const reorderQuery = useQuery({
    queryKey: ['orders', 'reorder-baskets', userId, town.id],
    queryFn: async () => {
      const res = await orderRepository.getReorderBaskets(town.id, 1);
      return res.ok ? res.value : [];
    },
  });

  const basket = reorderQuery.data?.[0] ?? null;
  const available = basket?.items.filter((item) => item.is_available) ?? [];
  const first = available[0];
  if (!basket || !basket.shop_is_open || !first) {
    return null;
  }

  const summary = available
    .slice(0, 3)
    .map((item) => item.title)
    .join(', ');

  const reorder = () => {
    const shopMeta = {
      id: basket.shop_id,
      townId: town.id,
      name: basket.shop_name,
      slug: basket.shop_slug,
      minOrderPaise: basket.shop_min_order_paise,
      deliveryFeePaise: basket.shop_delivery_fee_paise,
      freeDeliveryAbovePaise: town.free_delivery_above_paise,
      phoneWhatsapp: basket.shop_phone_whatsapp,
      upiId: basket.shop_upi_id,
    };

    replaceCartWithItem(
      shopMeta,
      {
        listingId: first.listing_id,
        title: first.title,
        listingType: first.listing_type,
        pricePaise: first.current_price_paise,
        unitLabel: first.unit_label,
        stockQty: first.stock_qty,
        imageUrl: first.image_url ?? null,
      },
      first.qty,
    );

    for (const next of available.slice(1)) {
      addItem(
        shopMeta,
        {
          listingId: next.listing_id,
          title: next.title,
          listingType: next.listing_type,
          pricePaise: next.current_price_paise,
          unitLabel: next.unit_label,
          stockQty: next.stock_qty,
          imageUrl: next.image_url ?? null,
        },
        next.qty,
      );
    }

    navigate('/cart');
  };

  return (
    <div className="flex flex-none flex-col gap-2.5 rounded-[20px] bg-white p-3.5 shadow-[0_3px_12px_rgba(6,40,43,0.06)]">
      <div className="flex items-center justify-between gap-2.5">
        <div className="min-w-0">
          <b className="block text-[15px] font-bold text-ink">Repeat last order?</b>
          <div className="truncate text-[12px] text-muted">{summary}</div>
        </div>
        <button
          type="button"
          onClick={reorder}
          className="flex h-11 shrink-0 items-center rounded-[14px] bg-brand px-4 text-[13px] font-extrabold text-white"
        >
          Order again
        </button>
      </div>
    </div>
  );
}
