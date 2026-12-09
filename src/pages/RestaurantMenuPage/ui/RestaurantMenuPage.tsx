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
  restaurantMenuToNearbyListings,
} from '@/shared/lib/martCategories';

export function RestaurantMenuPage() {
  const { restaurantSlug } = useParams<{ restaurantSlug: string }>();
  const navigate = useNavigate();
  const { activeTown, launchedTowns } = useTownContext();
  const { shop: cartShop, items: cartItems, replaceCartWithItem, setDrawerOpen } = useCartStore();
  const totals = computeCartTotals(cartItems, cartShop);

  const [vegOnly, setVegOnly] = useState(false);
  const [searchMenu, setSearchMenu] = useState('');
  const [conflictPrompt, setConflictPrompt] = useState<ShopConflictPrompt | null>(null);

  const restaurant =
    TEMPLATE_RESTAURANTS.find((r) => r.slug === restaurantSlug) ?? TEMPLATE_RESTAURANTS[0];
  const resolvedTown = activeTown ?? launchedTowns[0] ?? {
    id: 'default-town',
    name: 'Green Park Colony',
    slug: 'green-park',
    state: 'Telangana',
    lat: 17.385,
    lng: 78.4867,
    service_radius_meters: 10000,
    default_search_radius_meters: 10000,
    default_delivery_fee_paise: 2000,
    free_delivery_above_paise: 19900,
    is_active: true,
    enabled_categories: ['Groceries', 'Food & Restaurants'],
  };

  if (!restaurant) {
    return null;
  }

  const menuListings = restaurantMenuToNearbyListings(restaurant, resolvedTown);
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
    id: `template-rest-${restaurant.slug}`,
    townId: resolvedTown.id,
    name: restaurant.name,
    slug: restaurant.slug,
    minOrderPaise: 9900,
    deliveryFeePaise: 2000,
    freeDeliveryAbovePaise: 19900,
    phoneWhatsapp: '919876543210',
    upiId: null,
  };

  return (
    <div className="-mx-4 -mt-5 min-h-[calc(100dvh-5rem)] bg-[#f8fbf9] pb-24 sm:mx-0 sm:mt-0 sm:rounded-3xl sm:border sm:border-slate-100">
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
            Partner Restaurant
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
        <div className="fixed right-0 bottom-18 left-0 z-30 flex justify-center px-4">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex items-center gap-2 rounded-full bg-[#144d29] px-5 py-2.5 text-xs font-extrabold text-white shadow-lg hover:bg-[#0f3d20]"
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
