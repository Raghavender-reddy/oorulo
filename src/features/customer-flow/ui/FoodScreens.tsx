import { UtensilsCrossed } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { NearbyListing } from '@/entities/listing';
import type { Town } from '@/entities/town';
import type { ShopConflictPrompt } from '@/features/cart';
import { formatPaiseToInr } from '@/shared/lib/format';
import { resolveProductImageUrl } from '@/shared/lib/productImages';
import { ProductRowSkeleton } from '@/shared/ui/Skeleton';
import {
  dishDietaryType,
  useFoodCatalog,
  type FoodRestaurant,
} from '../model/useFoodCatalog';
import {
  AddControl,
  buildConflictPrompt,
  CartConflictGate,
  CartSummaryBar,
  CustomerScreen,
  EmptyState,
  ScreenHeader,
  StoreHeader,
} from './kit';

const FOOD_CHIPS = ['Biryani', 'Dosa', 'Meals', 'Juices', 'Sweets'] as const;

function VegMark({ nonVeg }: { readonly nonVeg: boolean }) {
  const color = nonVeg ? 'border-error text-error' : 'border-brand text-brand';
  return (
    <span
      role="img"
      aria-label={nonVeg ? 'Non-veg' : 'Veg'}
      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border-2 ${color}`}
    >
      <span className="h-2 w-2 rounded-full bg-current" />
    </span>
  );
}

function matchesChip(restaurant: FoodRestaurant, chip: string): boolean {
  const needle = chip.toLowerCase();
  return (
    `${restaurant.shop.name} ${restaurant.shop.description ?? ''} ${restaurant.shop.category}`
      .toLowerCase()
      .includes(needle) ||
    restaurant.dishes.some((dish) => `${dish.title} ${dish.category}`.toLowerCase().includes(needle))
  );
}

/** R_Food: restaurants of the town as cards, with a tag when closed. */
export function RestaurantsScreen({ town }: { readonly town: Town }) {
  const navigate = useNavigate();
  const catalog = useFoodCatalog(town);
  const [chip, setChip] = useState<string | null>(null);

  const visible = useMemo(
    () => (chip ? catalog.restaurants.filter((r) => matchesChip(r, chip)) : catalog.restaurants),
    [catalog.restaurants, chip],
  );

  return (
    <CustomerScreen>
      <StoreHeader
        town={town}
        hoursLabel={catalog.restaurants.some((r) => r.open) ? 'Open' : 'Closed'}
        searchPlaceholder="Search dishes or restaurants"
        onSearch={() => navigate(`/t/${town.slug}?view=search`)}
      />

      <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 py-3 md:flex-wrap md:px-0 md:py-5">
        {FOOD_CHIPS.map((label) => (
          <button
            key={label}
            type="button"
            onClick={() => setChip((current) => (current === label ? null : label))}
            className={`h-9 shrink-0 rounded-full border px-3.5 text-[12px] font-extrabold transition ${
              chip === label ? 'border-food bg-food text-white' : 'border-line bg-white text-ink hover:border-food/40'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="space-y-3 px-4 md:space-y-4 md:px-0">
        <h2 className="text-[15px] font-extrabold text-ink md:text-lg">
          {chip ? `${chip} restaurants` : 'Restaurants near you'}
        </h2>

        {catalog.isLoading ? (
          <ProductRowSkeleton label="Loading restaurants…" />
        ) : visible.length > 0 ? (
          <div className="space-y-3 md:grid md:grid-cols-2 md:gap-4 md:space-y-0 lg:grid-cols-3">
            {visible.map((restaurant) => (
              <button
                key={restaurant.shop.id}
                type="button"
                onClick={() => navigate(`/restaurant/${restaurant.shop.slug}`)}
                className={`flex w-full items-center gap-3 rounded-[22px] border border-line bg-white p-3 text-left transition hover:shadow-md md:p-4 ${
                  restaurant.open ? '' : 'opacity-75'
                }`}
              >
                {restaurant.shop.cover_image_url ? (
                  <img
                    src={restaurant.shop.cover_image_url}
                    alt=""
                    loading="lazy"
                    className="h-16 w-16 shrink-0 rounded-2xl border border-line object-cover md:h-20 md:w-20"
                  />
                ) : (
                  <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-food-bg md:h-20 md:w-20">
                    <UtensilsCrossed className="h-7 w-7 text-food" aria-hidden="true" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-extrabold text-ink md:text-base">
                    {restaurant.shop.name}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] font-semibold text-muted md:text-xs">
                    {restaurant.shop.description || restaurant.shop.category}
                    {restaurant.dishes.length > 0 ? ` · ${restaurant.dishes.length} dishes` : ''}
                  </span>
                  <span
                    className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                      restaurant.open ? 'bg-food-bg text-food' : 'bg-warn-bg text-warn-ink'
                    }`}
                  >
                    {restaurant.open ? 'Accepting orders' : (restaurant.closedNote ?? 'Closed')}
                  </span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <EmptyState
            title={chip ? `No ${chip.toLowerCase()} right now` : 'Restaurants coming soon'}
            body="We are adding restaurants in your town. Please check the grocery store while you wait."
            action={
              <button
                type="button"
                onClick={() => navigate(`/t/${town.slug}`)}
                className="h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
              >
                Back to store
              </button>
            }
          />
        )}
      </div>

      <CartSummaryBar />
    </CustomerScreen>
  );
}

type DietFilter = 'all' | 'veg' | 'nonveg';

function groupBySection(dishes: readonly NearbyListing[]): [string, NearbyListing[]][] {
  const sections = new Map<string, NearbyListing[]>();
  for (const dish of dishes) {
    const name = dish.category.trim() || 'Menu';
    sections.set(name, [...(sections.get(name) ?? []), dish]);
  }
  return [...sections.entries()];
}

/**
 * R_Menu, R_RestClosed, R_DishOut: sections, photo, price, veg marker and a stepper.
 * Closed restaurant: the menu stays readable, add buttons are disabled, a note says when it reopens.
 */
export function FoodMenuScreen({
  town,
  restaurantSlug,
}: {
  readonly town: Town;
  readonly restaurantSlug?: string;
}) {
  const navigate = useNavigate();
  const catalog = useFoodCatalog(town);
  const [conflict, setConflict] = useState<ShopConflictPrompt | null>(null);
  const [diet, setDiet] = useState<DietFilter>('all');

  const restaurant =
    catalog.all.find((r) => r.shop.slug === restaurantSlug) ??
    (restaurantSlug ? null : (catalog.restaurants[0] ?? null));
  const isFood = (restaurant?.service ?? 'food') === 'food';
  const backView = isFood ? 'view=food' : `view=partners&service=${restaurant?.service ?? 'food'}`;

  const dishes = useMemo(() => {
    const all = restaurant?.dishes ?? [];
    if (diet === 'veg') return all.filter((d) => dishDietaryType(d) === 'VEG');
    if (diet === 'nonveg') {
      return all.filter((d) => {
        const dt = dishDietaryType(d);
        return dt === 'NON_VEG' || dt === 'EGG';
      });
    }
    return all;
  }, [restaurant, diet]);

  const closed = restaurant ? !restaurant.open : false;

  return (
    <CustomerScreen>
      <ScreenHeader
        title={restaurant?.shop.name ?? 'Shop'}
        subtitle={restaurant?.shop.description || restaurant?.shop.category || 'Freshly prepared'}
        onBack={() => navigate(`/t/${town.slug}?${backView}`)}
      />

      <div className="space-y-4 px-4 py-3 md:space-y-6 md:px-0 md:py-5">
        {closed ? (
          <div
            role="status"
            className="rounded-[14px] bg-warn-bg px-3 py-2.5 text-center text-[12px] font-extrabold text-warn-ink"
          >
            {restaurant?.closedNote ?? 'Closed right now'}. You can read the menu, but ordering is off.
          </div>
        ) : null}

        {isFood ? (
        <div className="flex items-center gap-2 overflow-x-auto">
          {(
            [
              ['all', 'All'],
              ['veg', 'Veg'],
              ['nonveg', 'Non-veg'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setDiet(id)}
              className={`rounded-full border px-3 py-1.5 text-[11px] font-extrabold md:px-4 md:py-2 md:text-xs ${
                diet === id ? 'border-food bg-food-bg text-food' : 'border-line bg-white text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        ) : null}

        {catalog.isLoading ? (
          <ProductRowSkeleton label="Loading menu…" imageClassName="h-20 w-20" />
        ) : !restaurant ? (
          <EmptyState
            title="Shop not found"
            body="This shop is not available in your town."
            action={
              <button
                type="button"
                onClick={() => navigate(`/t/${town.slug}?view=food`)}
                className="h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
              >
                See restaurants
              </button>
            }
          />
        ) : dishes.length > 0 ? (
          groupBySection(dishes).map(([section, items]) => (
            <section key={section} className="space-y-2 md:space-y-3">
              <h2 className="text-[13px] font-extrabold text-ink md:text-base">{section}</h2>
              <div className="space-y-2 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
              {items.map((item) => {
                const out = item.stock_qty <= 0;
                return (
                  <article
                    key={item.id}
                    className={`flex items-start gap-3 rounded-2xl border border-line bg-white p-3 transition hover:shadow-sm md:p-4 ${
                      out ? 'opacity-60' : ''
                    }`}
                  >
                    <img
                      src={resolveProductImageUrl(item.title, item.category, item.image_url)}
                      alt=""
                      loading="lazy"
                      className={`h-20 w-20 shrink-0 rounded-xl border border-line object-cover ${
                        out ? 'grayscale' : ''
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {isFood && dishDietaryType(item) !== null ? (
                          <VegMark nonVeg={dishDietaryType(item) !== 'VEG'} />
                        ) : null}
                        <p className="text-[13px] font-extrabold text-ink md:text-sm">{item.title}</p>
                      </div>
                      {item.description ? (
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-muted md:text-xs">{item.description}</p>
                      ) : null}
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold text-ink">
                          {formatPaiseToInr(item.price_paise)}
                        </span>
                        {out ? (
                          <span className="rounded bg-error-bg px-1.5 py-0.5 text-[9px] font-extrabold text-error">
                            Not available now
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div className="shrink-0">
                      <AddControl
                        item={item}
                        compact
                        tone="food"
                        disabled={closed}
                        disabledLabel="CLOSED"
                        onConflict={(name) => setConflict(buildConflictPrompt(item, name))}
                      />
                    </div>
                  </article>
                );
              })}
              </div>
            </section>
          ))
        ) : (
          <EmptyState
            title={diet === 'all' ? 'Menu being prepared' : 'No dishes in this filter'}
            body={
              diet === 'all'
                ? 'This restaurant has not added dishes yet. Please check back soon.'
                : 'Try another filter to see the full menu.'
            }
          />
        )}
      </div>

      <CartSummaryBar />
      <CartConflictGate prompt={conflict} onClose={() => setConflict(null)} />
    </CustomerScreen>
  );
}
