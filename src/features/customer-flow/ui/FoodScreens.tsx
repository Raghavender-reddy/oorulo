import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Town } from '@/entities/town';
import type { ShopConflictPrompt } from '@/features/cart';
import { formatPaiseToInr } from '@/shared/lib/format';
import { resolveProductImageUrl } from '@/shared/lib/productImages';
import { useStorefront } from '../model/useStorefront';
import {
  AddControl,
  buildConflictPrompt,
  CartConflictGate,
  CartSummaryBar,
  CustomerScreen,
  EmptyState,
  ProductRow,
  ScreenHeader,
  StoreHeader,
} from './kit';

const FOOD_CHIPS = ['Biryani', 'Dosa', 'Meals', 'Juices', 'Sweets'] as const;

export function RestaurantsScreen({ town }: { readonly town: Town }) {
  const navigate = useNavigate();
  const store = useStorefront(town);
  const [chip, setChip] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ShopConflictPrompt | null>(null);

  const dishes = useMemo(() => {
    if (!chip) return store.food;
    return store.food.filter((item) =>
      `${item.title} ${item.category}`.toLowerCase().includes(chip.toLowerCase()),
    );
  }, [store.food, chip]);

  const kitchenName = store.hub?.name ?? 'Mana Oori Kitchen';
  const kitchenSlug = store.hub?.slug ?? 'mana-oori-kitchen';
  const closed = store.hub ? !store.hub.is_open : false;

  return (
    <CustomerScreen>
      <StoreHeader
        town={town}
        hoursLabel={closed ? 'Closed' : '7am–7pm'}
        searchPlaceholder="Search dishes or restaurants"
        onSearch={() => navigate(`/t/${town.slug}?view=search`)}
      />

      <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 py-3">
        {FOOD_CHIPS.map((label) => (
          <button
            key={label}
            type="button"
            onClick={() => setChip((current) => (current === label ? null : label))}
            className={`h-9 shrink-0 rounded-full border px-3.5 text-[12px] font-extrabold ${
              chip === label ? 'border-brand bg-brand text-white' : 'border-line bg-white text-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="space-y-4 px-4">
        <section className="space-y-2">
          <h2 className="text-[15px] font-extrabold text-ink">Restaurants near you</h2>

          <button
            type="button"
            onClick={() => navigate(`/restaurant/${kitchenSlug}`)}
            className="flex w-full items-center gap-3 rounded-[22px] border border-line bg-white p-3 text-left"
          >
            <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-food-bg text-2xl">
              🍛
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-extrabold text-ink">{kitchenName}</span>
              <span className="mt-0.5 block text-[11px] font-semibold text-muted">
                {store.food.length > 0
                  ? `${store.food.length} dishes · Freshly prepared`
                  : 'Menu being prepared'}
              </span>
              <span className="mt-1 inline-flex rounded-full bg-tint px-2 py-0.5 text-[10px] font-extrabold text-brand">
                {closed ? 'Currently closed' : 'Accepting orders'}
              </span>
            </span>
            <span className="shrink-0 text-xs font-extrabold text-brand">
              {store.food[0] ? formatPaiseToInr(store.food[0].price_paise) : ''}
            </span>
          </button>
        </section>

        <section className="space-y-2">
          <h2 className="text-[15px] font-extrabold text-ink">
            {chip ? `${chip} near you` : 'Popular dishes'}
          </h2>
          {store.isLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-20 animate-pulse rounded-2xl bg-white" />
              ))}
            </div>
          ) : dishes.length > 0 ? (
            <div className="rounded-2xl border border-line bg-white px-3">
              {dishes.map((item) => (
                <ProductRow
                  key={item.id}
                  item={item}
                  onOpen={() => navigate(`/t/${town.slug}?view=product&id=${item.id}`)}
                  onConflict={(name) => setConflict(buildConflictPrompt(item, name))}
                />
              ))}
            </div>
          ) : (
            <EmptyState
              title={chip ? `No ${chip.toLowerCase()} right now` : 'Kitchen menu coming soon'}
              body="The kitchen is adding dishes. Please check the grocery store while you wait."
            />
          )}
        </section>
      </div>

      <CartSummaryBar />
      <CartConflictGate prompt={conflict} onClose={() => setConflict(null)} />
    </CustomerScreen>
  );
}

export function FoodMenuScreen({ town }: { readonly town: Town; readonly restaurantSlug?: string }) {
  const navigate = useNavigate();
  const store = useStorefront(town);
  const [conflict, setConflict] = useState<ShopConflictPrompt | null>(null);

  const kitchenName = store.hub?.name ?? 'Mana Oori Kitchen';
  const closed = store.hub ? !store.hub.is_open : false;

  return (
    <CustomerScreen>
      <ScreenHeader title={kitchenName} subtitle="Mana Oori Kitchen · Freshly prepared" />

      <div className="space-y-4 px-4 py-3">
        {closed ? (
          <div className="rounded-[14px] bg-warn-bg px-3 py-2.5 text-center text-[12px] font-extrabold text-warn-ink">
            This kitchen is closed right now. Please order again during opening hours.
          </div>
        ) : null}

        <div className="flex items-center gap-2 overflow-x-auto">
          <span className="rounded-full bg-food-bg px-3 py-1.5 text-[11px] font-extrabold text-food">
            Bestsellers
          </span>
          <span className="rounded-full border border-line bg-white px-3 py-1.5 text-[11px] font-extrabold text-ink">
            Veg
          </span>
          <span className="rounded-full border border-line bg-white px-3 py-1.5 text-[11px] font-extrabold text-ink">
            Non-veg
          </span>
        </div>

        {store.isLoading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-24 animate-pulse rounded-2xl bg-white" />
            ))}
          </div>
        ) : store.food.length > 0 ? (
          <div className="space-y-2">
            {store.food.map((item) => {
              const out = item.stock_qty <= 0;
              return (
                <article
                  key={item.id}
                  className="flex items-start gap-3 rounded-2xl border border-line bg-white p-3"
                >
                  <img
                    src={resolveProductImageUrl(item.title, item.category, item.image_url)}
                    alt=""
                    className="h-20 w-20 shrink-0 rounded-xl border border-line object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-extrabold text-ink">{item.title}</p>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-muted">{item.description}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <span className="text-sm font-extrabold text-ink">
                        {formatPaiseToInr(item.price_paise)}
                      </span>
                      {out ? (
                        <span className="rounded bg-error-bg px-1.5 py-0.5 text-[9px] font-extrabold text-error">
                          UNAVAILABLE
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="shrink-0">
                    <AddControl
                      item={item}
                      compact
                      onConflict={(name) => setConflict(buildConflictPrompt(item, name))}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState
            title="Menu being prepared"
            body="The kitchen has not added dishes yet. Please check back soon."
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
      <CartConflictGate prompt={conflict} onClose={() => setConflict(null)} />
    </CustomerScreen>
  );
}
