import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  MapPin,
  Search,
  Star,
  UtensilsCrossed,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  CartItemAction,
  ShopConflictModal,
  computeCartTotals,
  useCartStore,
  type CartShopMeta,
  type ShopConflictPrompt,
} from '@/features/cart';
import { useTownContext } from '@/features/town-discovery';
import { formatPaiseToInr } from '@/shared/lib/format';
import {
  TEMPLATE_RESTAURANTS,
  TEMPLATE_RESTAURANT_MENU_ITEMS,
  isFoodRestaurantCategory,
  restaurantMenuToNearbyListings,
} from '@/shared/lib/martCategories';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';

interface DbShopRow {
  readonly id: string;
  readonly town_id: string;
  readonly name: string;
  readonly slug: string;
  readonly address_line: string;
  readonly phone_whatsapp: string;
  readonly upi_id: string | null;
  readonly is_open: boolean;
}

interface DbMenuListingRow {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly category: string;
  readonly price_paise: number;
  readonly mrp_paise: number | null;
  readonly unit_label: string;
  readonly stock_qty: number;
  readonly image_url: string | null;
  readonly is_available: boolean;
}

export function RestaurantMenuPage() {
  const { restaurantSlug } = useParams<{ restaurantSlug: string }>();
  const navigate = useNavigate();
  const { activeTown, launchedTowns } = useTownContext();
  const { shop: cartShop, items: cartItems, replaceCartWithItem, setDrawerOpen } = useCartStore();
  const totals = computeCartTotals(cartItems, cartShop);

  const [vegOnly, setVegOnly] = useState(false);
  const [searchMenu, setSearchMenu] = useState('');
  const [conflictPrompt, setConflictPrompt] = useState<ShopConflictPrompt | null>(null);

  const resolvedTown = activeTown ?? launchedTowns[0] ?? null;

  const liveRestaurantQuery = useQuery({
    queryKey: ['restaurant-menu', restaurantSlug, resolvedTown?.id],
    enabled: Boolean(resolvedTown && isSupabaseConfigured()),
    queryFn: async () => {
      if (!resolvedTown) return null;
      const client = getSupabaseClient();
      // Phase A hub model: restaurants are food listings owned by the
      // town-local Oorulo hub shop, not separate third-party shops.
      const { data: shopRow, error: shopError } = await client
        .from('shops')
        .select('id, town_id, name, slug, address_line, phone_whatsapp, upi_id, is_open')
        .eq('town_id', resolvedTown.id)
        .eq('is_hub', true)
        .is('deleted_at', null)
        .maybeSingle();
      if (shopError) throw shopError;
      if (!shopRow) return null;
      const typedShop = shopRow as DbShopRow;
      const { data: menuRows, error: menuError } = await client
        .from('listings')
        .select('id, title, description, category, price_paise, mrp_paise, unit_label, stock_qty, image_url, is_available')
        .eq('shop_id', typedShop.id)
        .eq('is_available', true)
        .order('title', { ascending: true });
      if (menuError) throw menuError;
      const menu = ((menuRows ?? []) as DbMenuListingRow[]).filter((row) =>
        isFoodRestaurantCategory(row.category),
      );
      return { shop: typedShop, menu };
    },
  });

  const templateRestaurant =
    TEMPLATE_RESTAURANTS.find((r) => r.slug === restaurantSlug) ?? TEMPLATE_RESTAURANTS[0]!;

  const liveShop = liveRestaurantQuery.data?.shop ?? null;
  const liveMenu = liveRestaurantQuery.data?.menu ?? [];

  if (!resolvedTown) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Loading restaurant menu...
      </div>
    );
  }

  if (isSupabaseConfigured() && liveRestaurantQuery.isPending) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Loading restaurant menu...
      </div>
    );
  }

  if (isSupabaseConfigured() && liveRestaurantQuery.isFetched && !liveShop) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Hot food is not available in {resolvedTown.name} yet. Please check back soon.
      </div>
    );
  }

  const restaurant = liveShop
    ? {
        slug: liveShop.slug,
        name: liveShop.name,
        cuisine: 'Mana Oori Kitchen • Freshly Prepared',
        rating: 4.5,
        etaMins: 25,
        addressLine: liveShop.address_line,
        offerText: liveShop.is_open ? 'Accepting Orders' : 'Currently Closed',
      }
    : templateRestaurant;

  const menuListings = liveShop
    ? liveMenu.map((m) => ({
        id: m.id,
        title: m.title,
        description: m.description ?? '',
        category: m.category,
        price_paise: m.price_paise,
        mrp_paise: m.mrp_paise,
        unit_label: m.unit_label ?? '1 plate',
        stock_qty: m.stock_qty > 0 ? m.stock_qty : 20,
        image_url: m.image_url,
      }))
    : restaurantMenuToNearbyListings(templateRestaurant, resolvedTown);

  const rawMenu = TEMPLATE_RESTAURANT_MENU_ITEMS.filter(
    (m) => m.restaurantSlug === restaurant.slug,
  );

  const filteredMenu = menuListings.filter((item) => {
    const raw = rawMenu.find((m) => m.id === item.id);
    if (vegOnly && raw && !raw.isVeg) {
      return false;
    }
    if (searchMenu.trim().length > 0) {
      const q = searchMenu.trim().toLowerCase();
      if (
        !item.title.toLowerCase().includes(q) &&
        !item.category.toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    return true;
  });

  const shopMeta: CartShopMeta = {
    id: liveShop?.id ?? `template-rest-${restaurant.slug}`,
    townId: liveShop?.town_id ?? resolvedTown.id,
    name: restaurant.name,
    slug: restaurant.slug,
    minOrderPaise: 20000,
    deliveryFeePaise: 2000,
    freeDeliveryAbovePaise: 0,
    phoneWhatsapp: liveShop?.phone_whatsapp ?? '919876543210',
    upiId: liveShop?.upi_id ?? null,
  };

  return (
    <div className="-mx-4 -mt-5 min-h-[calc(100dvh-5rem)] bg-[var(--oorulo-bg)] pb-32 sm:mx-0 sm:mt-0 sm:rounded-3xl sm:border sm:border-slate-200/80">
      {/* Restaurant Hero Header */}
      <header className="border-b border-slate-100 bg-white px-4 pt-3 pb-4">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Back"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 text-slate-800 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>

          <span className="inline-flex items-center gap-1 rounded-full bg-[#e6f6ec] px-3 py-1 text-[11px] font-extrabold text-[#144d29]">
            <UtensilsCrossed className="h-3 w-3" aria-hidden="true" />
            Mana Oori Kitchen
          </span>
        </div>

        <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-lg font-extrabold text-slate-900">{restaurant.name}</h1>
              <p className="mt-0.5 text-xs text-slate-500">{restaurant.cuisine}</p>
            </div>
            <span className="inline-flex items-center gap-0.5 rounded-lg bg-[#16a34a] px-2 py-1 text-xs font-extrabold text-white">
              {restaurant.rating.toFixed(1)} <Star className="h-3 w-3 fill-white" />
            </span>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2.5 text-[11px] font-semibold text-slate-600">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-[#144d29]" aria-hidden="true" />
              {restaurant.etaMins} mins
            </span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-[#144d29]" aria-hidden="true" />
              {restaurant.addressLine}, {resolvedTown.name}
            </span>
            <span className="rounded-full bg-[#e6f6ec] px-2 py-0.5 text-[10px] font-bold text-[#144d29]">
              {restaurant.offerText}
            </span>
          </div>
        </div>

        {/* Menu Search & Veg Filter */}
        <div className="mt-3 flex items-center gap-2">
          <div className="flex h-10 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3">
            <Search className="h-4 w-4 text-slate-400" aria-hidden="true" />
            <input
              type="search"
              value={searchMenu}
              onChange={(e) => setSearchMenu(e.target.value)}
              placeholder="Search dishes, biryani, dosa..."
              className="w-full bg-transparent text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setVegOnly((v) => !v)}
            className={`h-10 shrink-0 rounded-xl border px-3 text-xs font-extrabold transition ${
              vegOnly
                ? 'border-[#16a34a] bg-[#e6f6ec] text-[#144d29]'
                : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            Veg Only
          </button>
        </div>
      </header>

      {/* Menu Dishes */}
      <div className="space-y-2.5 p-4">
        <p className="text-[11px] font-extrabold tracking-wider text-slate-600 uppercase">
          MENU ({filteredMenu.length} DISHES)
        </p>

        {liveShop && liveMenu.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
            Our kitchen menu for {resolvedTown.name} is being prepared. Please check back soon.
          </div>
        ) : null}

        {filteredMenu.map((dish) => {
          const raw = rawMenu.find((m) => m.id === dish.id);
          const isVeg = raw?.isVeg ?? true;
          return (
            <article
              key={dish.id}
              className="flex items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded border ${
                      isVeg ? 'border-emerald-600' : 'border-rose-600'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        isVeg ? 'bg-emerald-600' : 'bg-rose-600'
                      }`}
                    />
                  </span>
                  {raw?.bestseller ? (
                    <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[9px] font-extrabold text-orange-800">
                      Bestseller
                    </span>
                  ) : null}
                  <span className="text-[10px] font-bold text-slate-400">{dish.category}</span>
                </div>

                <h2 className="mt-1 text-sm font-extrabold text-slate-900">{dish.title}</h2>
                <div className="mt-0.5 flex items-baseline gap-1.5">
                  <span className="text-sm font-extrabold text-slate-900">
                    {formatPaiseToInr(dish.price_paise)}
                  </span>
                  {dish.mrp_paise && dish.mrp_paise > dish.price_paise ? (
                    <span className="text-xs text-slate-400 line-through">
                      {formatPaiseToInr(dish.mrp_paise)}
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-500">
                  {dish.description}
                </p>
              </div>

              <div className="flex shrink-0 flex-col items-center gap-2">
                <img
                  src={dish.image_url ?? '/images/grocery/rice-sona.webp'}
                  alt={dish.title}
                  className="h-20 w-20 rounded-xl border border-slate-100 object-cover"
                />
                <CartItemAction
                  compact
                  shop={shopMeta}
                  item={{
                    listingId: dish.id,
                    serviceSlug: 'food',
                    shopId: shopMeta.id,
                    shopName: shopMeta.name,
                    title: dish.title,
                    listingType: 'PRODUCT',
                    pricePaise: dish.price_paise,
                    unitLabel: dish.unit_label,
                    stockQty: dish.stock_qty,
                    imageUrl: dish.image_url ?? null,
                  }}
                  onShopConflict={(existingShopName) =>
                    setConflictPrompt({
                      existingShopName,
                      pendingShop: shopMeta,
                      pendingItem: {
                        listingId: dish.id,
                        serviceSlug: 'food',
                        shopId: shopMeta.id,
                        shopName: shopMeta.name,
                        title: dish.title,
                        listingType: 'PRODUCT',
                        pricePaise: dish.price_paise,
                        unitLabel: dish.unit_label,
                        stockQty: dish.stock_qty,
                        imageUrl: dish.image_url ?? null,
                      },
                    })
                  }
                />
              </div>
            </article>
          );
        })}
      </div>

      {totals.itemCount > 0 ? (
        <div className="pointer-events-none fixed right-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-0 z-30 flex justify-center px-4">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="pointer-events-auto inline-flex h-10 items-center gap-2 rounded-full bg-[var(--oorulo-primary)] px-5 text-xs font-bold text-white shadow-[var(--oorulo-shadow-md)] transition-colors hover:bg-[var(--oorulo-primary-hover)]"
          >
            <span>
              {totals.itemCount} {totals.itemCount === 1 ? 'item' : 'items'} •{' '}
              {formatPaiseToInr(totals.subtotalPaise)} • View Cart
            </span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <ShopConflictModal
        prompt={conflictPrompt}
        onCancel={() => setConflictPrompt(null)}
        onReplace={(prompt) => {
          replaceCartWithItem(prompt.pendingShop, prompt.pendingItem);
          setConflictPrompt(null);
        }}
      />
    </div>
  );
}
