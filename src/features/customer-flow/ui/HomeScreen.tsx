import { useQuery } from '@tanstack/react-query';
import { useMemo, useState, type ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';
import type { NearbyListing } from '@/entities/listing';
import type { Town } from '@/entities/town';
import { useAuth } from '@/features/auth';
import { useCartStore, type ShopConflictPrompt } from '@/features/cart';
import { useTownContext } from '@/features/town-discovery';
import { orderRepository } from '@/shared/config/container';
import { formatPaiseToInr } from '@/shared/lib/format';
import { formatPaymentMethodsLabel, usePlatformConfig } from '@/shared/lib/platformConfig';
import { resolveProductImageUrl } from '@/shared/lib/productImages';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import { ProductRowSkeleton } from '@/shared/ui/Skeleton';
import { bannerOffers, useLiveOffers } from '@/features/offers';
import { useStorefrontCategories } from '../model/useStorefrontCategories';
import { useServiceHours } from '../model/useServiceHours';
import { PARTNER_LABEL, useFoodCatalog, type PartnerService } from '../model/useFoodCatalog';
import { useStorefront } from '../model/useStorefront';
import {
  BiryaniOfferArt,
  DairyEggsArt,
  DrinksArt,
  FoodTileArt,
  FreshOfferArt,
  GenericProductArt,
  GroceryTileArt,
  IceCreamArt,
  MilkProductArt,
  OilMasalaArt,
  OilProductArt,
  RiceDalArt,
  RiceProductArt,
  SnacksArt,
  SweetsArt,
  TomatoProductArt,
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
  ProductRow,
  SectionTitle,
  StoreHeader,
} from './kit';

interface TileVisual {
  readonly bg: string;
  readonly Art: () => ReactElement;
}

const CATEGORY_VISUALS: Record<string, TileVisual> = {
  'veg-fruits': { bg: 'bg-[#DDF3E2]', Art: VegFruitsArt },
  'rice-dal': { bg: 'bg-[#FFEBC2]', Art: RiceDalArt },
  'oil-masala': { bg: 'bg-[#FFE2D6]', Art: OilMasalaArt },
  'dairy-eggs': { bg: 'bg-[#DCEBFB]', Art: DairyEggsArt },
  snacks: { bg: 'bg-[#EEE3FB]', Art: SnacksArt },
  drinks: { bg: 'bg-[#FFE6CC]', Art: DrinksArt },
  sweets: { bg: 'bg-[#FBDDE8]', Art: SweetsArt },
  'ice-cream': { bg: 'bg-[#DDF0F5]', Art: IceCreamArt },
};

function resolveSavingsVisual(item: NearbyListing): TileVisual {
  const haystack = `${item.title} ${item.category}`.toLowerCase();
  if (/(rice|dal|atta|flour|pulse|toor|urad|moong|chana)/.test(haystack)) {
    return { bg: 'bg-[#FFEFC9]', Art: RiceProductArt };
  }
  if (/(oil|masala|spice|turmeric|chilli|jeera)/.test(haystack)) {
    return { bg: 'bg-[#FFF4C2]', Art: OilProductArt };
  }
  if (/(tomato|vegetable|fruit|onion|banana|apple|palak|potato|brinjal)/.test(haystack)) {
    return { bg: 'bg-[#FFE1DC]', Art: TomatoProductArt };
  }
  if (/(milk|dairy|curd|paneer|egg|butter|ghee)/.test(haystack)) {
    return { bg: 'bg-[#E0EEFC]', Art: MilkProductArt };
  }
  return { bg: 'bg-[#FFEFC9]', Art: GenericProductArt };
}

export function HomeScreen({ town }: { readonly town: Town }) {
  const categories = useStorefrontCategories();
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

  const inStockListings = useMemo(
    () =>
      store.listings.filter(
        (item) => item.listing_type === 'SERVICE' || item.stock_qty > 0,
      ),
    [store.listings],
  );
  const riceOffer =
    inStockListings.find((item) => /rice/i.test(item.title)) ?? inStockListings[0] ?? null;
  const hasVegFruits = inStockListings.some((item) =>
    /veg|fruit|tomato|onion|potato/i.test(`${item.category} ${item.title}`),
  );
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
    return row ? row.is_enabled_globally : false;
  };
  const partnerCatalog = useFoodCatalog(town);
  const partnerServices = (['pharmacy', 'electronics', 'home_services'] as const).filter(
    (svc: PartnerService) =>
      serviceOn(svc) && partnerCatalog.partners.some((entry) => entry.service === svc),
  );
  const groceryOn = serviceOn('grocery');
  const foodOn = serviceOn('food');
  const hasFood = store.food.some(
    (item) => item.listing_type === 'SERVICE' || item.stock_qty > 0,
  );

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

      <div className="flex flex-col gap-[18px] p-4 md:gap-7 md:px-0 md:py-6">
        <InfoStrip>
          {formatPaiseToInr(store.deliveryFeePaise)} delivery · {formatPaymentMethodsLabel(platformConfig)} · Min order{' '}
          {formatPaiseToInr(store.minOrderPaise)}
        </InfoStrip>

        {closed ? (
          <div className="rounded-[14px] border border-warn-bg bg-warn-bg px-3 py-2.5 text-center text-[12px] font-extrabold text-warn-ink">
            The store is closed now. You can browse, and ordering opens at {store.opensAtLabel}.
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-2.5 md:gap-5">
          {groceryOn ? (
          <button
            type="button"
            onClick={() => navigate(`${base}?view=category&cat=all`)}
            className="flex h-[104px] min-w-0 flex-col justify-between rounded-[22px] bg-[#DDF3CF] p-3 text-left text-ink transition hover:shadow-md md:h-[136px] md:flex-row md:items-center md:p-6"
          >
            <span>
              <b className="block text-[18px] font-bold md:text-2xl">Grocery</b>
              <span className="text-[11px] md:text-sm md:text-ink/75">Daily items</span>
            </span>
            <span className="self-end md:self-center md:scale-125">
              <GroceryTileArt />
            </span>
          </button>
          ) : null}
          {foodOn ? (
          <button
            type="button"
            onClick={() => navigate(`${base}?view=food`)}
            className="flex h-[104px] min-w-0 flex-col justify-between rounded-[22px] bg-food-bg p-3 text-left text-ink transition hover:shadow-md md:h-[136px] md:flex-row md:items-center md:p-6"
          >
            <span>
              <b className="block text-[18px] font-bold md:text-2xl">Food</b>
              <span className="text-[11px] md:text-sm md:text-ink/75">Local restaurants</span>
            </span>
            <span className="self-end md:self-center md:scale-125">
              <FoodTileArt />
            </span>
          </button>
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


        {banners.length > 0 ? (
          <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-2 md:gap-4 md:overflow-visible md:px-0 md:pb-0 lg:grid-cols-3" aria-label="Offers">
            {banners.map((banner) => (
              <button
                key={banner.id}
                type="button"
                onClick={() => {
                  if (banner.link_url?.startsWith('/') && !banner.link_url.startsWith('//')) {
                    navigate(banner.link_url);
                  } else if (banner.link_url && /^https?:\/\//i.test(banner.link_url)) {
                    window.open(banner.link_url, '_blank', 'noopener,noreferrer');
                  }
                }}
                className="relative h-[134px] w-[310px] shrink-0 overflow-hidden rounded-[24px] bg-gold text-left transition hover:shadow-md md:h-[168px] md:w-full"
              >
                <img src={banner.image_url ?? ''} alt={banner.title} className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        ) : (
          <div className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto md:grid md:grid-cols-3 md:gap-4 md:overflow-visible">
            {riceOffer ? (
              <button
                type="button"
                onClick={() => navigate(`${base}?view=product&id=${riceOffer.id}`)}
                className="flex h-[134px] w-[310px] shrink-0 snap-start items-center justify-between rounded-[24px] bg-gold p-4 text-left text-ink transition hover:shadow-md md:h-[156px] md:w-full md:p-5"
              >
                <span className="min-w-0">
                  <span className="block text-[11px] font-extrabold">BEST OFFER</span>
                  <span className="mt-1.5 block text-[23px] leading-7 font-extrabold">
                    <span className="line-clamp-1">{riceOffer.title}</span>
                    {formatPaiseToInr(riceOffer.price_paise)}
                  </span>
                </span>
                <img
                  src={resolveProductImageUrl(riceOffer.title, riceOffer.category, riceOffer.image_url)}
                  alt=""
                  className="h-[100px] w-[100px] shrink-0 rounded-2xl bg-white object-cover"
                />
              </button>
            ) : null}

            <button
              type="button"
              onClick={() =>
                navigate(`${base}?view=category&cat=${hasVegFruits ? 'veg-fruits' : 'all'}`)
              }
              className="flex h-[134px] w-[310px] shrink-0 snap-start items-center justify-between rounded-[24px] bg-[#00595B] p-4 text-left text-white transition hover:shadow-md md:h-[156px] md:w-full md:p-5"
            >
              <span>
                <span className="block text-[11px] font-extrabold">FRESH TODAY</span>
                <span className="mt-1.5 block text-[23px] leading-7 font-extrabold">
                  {hasVegFruits ? (
                    <>
                      Fresh veggies
                      <br />
                      and fruits
                    </>
                  ) : (
                    <>
                      Daily
                      <br />
                      essentials
                    </>
                  )}
                </span>
              </span>
              <FreshOfferArt />
            </button>

            {hasFood && foodOn ? (
              <button
                type="button"
                onClick={() => navigate(`${base}?view=food`)}
                className="flex h-[134px] w-[310px] shrink-0 snap-start items-center justify-between rounded-[24px] bg-food p-4 text-left text-white transition hover:shadow-md md:h-[156px] md:w-full md:p-5"
              >
                <span>
                  <span className="block text-[11px] font-extrabold">LOCAL FOOD</span>
                  <span className="mt-1.5 block text-[23px] leading-7 font-extrabold">
                    Hot
                    <br />
                    biryani
                  </span>
                </span>
                <BiryaniOfferArt />
              </button>
            ) : null}
          </div>
        )}

        {user ? <RepeatLastOrderCard town={town} userId={user.id} /> : null}

        {categories.length > 0 ? (
        <section className="space-y-3">
          <SectionTitle>Categories</SectionTitle>
          <div className="grid grid-cols-4 gap-2 md:grid-cols-6 md:gap-3.5 lg:grid-cols-8">
            {categories.map((cat) => {
              const visual = CATEGORY_VISUALS[cat.id] ?? {
                bg: 'bg-[#DDF3E2]',
                Art: GenericProductArt,
              };
              const Art = visual.Art;
              return (
              <button
                key={cat.id}
                type="button"
                onClick={() => navigate(`${base}?view=category&cat=${cat.id}`)}
                className="flex min-w-0 flex-col items-center gap-[5px] transition hover:-translate-y-0.5 md:gap-2"
              >
                <span
                  className={`flex h-20 w-full items-center justify-center rounded-[22px] ${visual.bg} md:h-24`}
                >
                  {cat.imageUrl ? (
                    <img
                      src={cat.imageUrl}
                      alt=""
                      className="h-full w-full rounded-[22px] object-cover"
                    />
                  ) : (
                    <Art />
                  )}
                </span>
                <span className="min-h-7 text-center text-[11px] leading-[14px] font-extrabold text-ink md:text-xs">
                  {cat.label}
                </span>
              </button>
              );
            })}
          </div>
        </section>
        ) : null}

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
            Today’s savings
          </SectionTitle>

          {store.isLoading ? (
            <ProductRowSkeleton label="Loading today’s savings…" />
          ) : savings.length > 0 ? (
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 md:gap-4 lg:grid-cols-4">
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

function SavingsCard({
  item,
  onOpen,
  onConflict,
}: {
  readonly item: NearbyListing;
  readonly onOpen: () => void;
  readonly onConflict: (existingShopName: string) => void;
}) {
  const hasDiscount =
    item.mrp_paise !== null && item.mrp_paise > item.price_paise;
  const savingPaise = hasDiscount ? (item.mrp_paise ?? 0) - item.price_paise : 0;
  const visual = resolveSavingsVisual(item);
  const Art = visual.Art;

  return (
    <article className="flex min-w-0 flex-col gap-[5px] rounded-[20px] bg-white p-[9px] shadow-[0_3px_12px_rgba(6,40,43,0.07)] transition hover:shadow-md md:gap-2 md:p-3.5">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${item.title}`}
        className={`relative flex h-[104px] w-full items-center justify-center rounded-[14px] ${visual.bg} md:h-[136px]`}
      >
        {hasDiscount ? (
          <span className="absolute top-1.5 left-1.5 rounded-lg bg-gold px-[7px] py-0.5 text-[10px] font-extrabold text-ink">
            SAVE {formatPaiseToInr(savingPaise)}
          </span>
        ) : null}
        <Art />
      </button>
      <b className="line-clamp-2 min-h-8 text-[12.5px] leading-4 font-bold text-ink">
        {item.title}
      </b>
      <span className="text-[11px] text-muted">{item.unit_label}</span>
      <div className="flex items-center justify-between gap-1">
        <span>
          <b className="text-[15px] font-bold text-ink">
            {formatPaiseToInr(item.price_paise)}
          </b>
          {hasDiscount ? (
            <>
              <br />
              <s className="text-[11px] text-muted">
                {formatPaiseToInr(item.mrp_paise ?? 0)}
              </s>
            </>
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
