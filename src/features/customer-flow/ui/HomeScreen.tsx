import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Town } from '@/entities/town';
import type { ShopConflictPrompt } from '@/features/cart';
import { useTownContext } from '@/features/town-discovery';
import { formatPaiseToInr } from '@/shared/lib/format';
import { resolveProductImageUrl } from '@/shared/lib/productImages';
import { ProductRowSkeleton } from '@/shared/ui/Skeleton';
import { useStorefrontCategories } from '../model/useStorefrontCategories';
import { useServiceHours } from '../model/useServiceHours';
import { useStorefront } from '../model/useStorefront';
import {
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

export function HomeScreen({ town }: { readonly town: Town }) {
  const categories = useStorefrontCategories();
  const navigate = useNavigate();
  const { deliveryPin, areaChecked } = useTownContext();
  const store = useStorefront(town);
  const [conflict, setConflict] = useState<ShopConflictPrompt | null>(null);

  const base = `/t/${town.slug}`;
  const savings = useMemo(() => {
    const rows = store.savings.length > 0 ? store.savings : store.listings;
    return rows.slice(0, 5);
  }, [store.savings, store.listings]);

  const newest = useMemo(() => {
    const savingsIds = new Set(savings.map((item) => item.id));
    return [...store.grocery]
      .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
      .filter((item) => !savingsIds.has(item.id))
      .slice(0, 6);
  }, [store.grocery, savings]);

  const riceOffer = store.listings.find((item) => /rice/i.test(item.title)) ?? store.listings[0];
  const veggieOffer =
    store.listings.find((item) => /tomato|vegetable|onion/i.test(item.title)) ?? riceOffer;

  const hours = useServiceHours();
  const closed = (store.hub ? !store.hub.is_open : false) || !hours.open;

  return (
    <CustomerScreen>
      <StoreHeader
        town={town}
        hoursLabel={closed ? 'Closed' : `${hours.opensAtLabel} – ${hours.closesAtLabel}`}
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

      <div className="space-y-5 px-4 pt-4">
        <InfoStrip>
          {formatPaiseToInr(store.deliveryFeePaise)} delivery · Cash / UPI · Min order{' '}
          {formatPaiseToInr(store.minOrderPaise)}
        </InfoStrip>

        {closed ? (
          <div className="rounded-[14px] border border-warn-bg bg-warn-bg px-3 py-2.5 text-center text-[12px] font-extrabold text-warn-ink">
            The store is closed now. You can browse, and ordering opens at {hours.opensAtLabel}.
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => navigate(`${base}?view=category&cat=all`)}
            className="flex h-[104px] flex-col justify-between rounded-[22px] bg-tint p-3 text-left text-ink"
          >
            <span>
              <span className="block text-lg leading-6 font-extrabold">Grocery</span>
              <span className="text-[11px] font-semibold text-ink/70">Daily items</span>
            </span>
            <GroceryTileArt />
          </button>
          <button
            type="button"
            onClick={() => navigate(`${base}?view=food`)}
            className="flex h-[104px] flex-col justify-between rounded-[22px] bg-food-bg p-3 text-left text-ink"
          >
            <span>
              <span className="block text-lg leading-6 font-extrabold">Food</span>
              <span className="text-[11px] font-semibold text-ink/70">Local restaurants</span>
            </span>
            <FoodTileArt />
          </button>
        </div>

        <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
          {riceOffer ? (
            <button
              type="button"
              onClick={() => navigate(`${base}?view=product&id=${riceOffer.id}`)}
              className="flex h-[134px] w-[310px] shrink-0 items-center justify-between rounded-[24px] bg-gold p-4 text-left text-ink"
            >
              <span>
                <span className="block text-[11px] font-extrabold tracking-wide">BEST OFFER</span>
                <span className="mt-1.5 block text-[23px] leading-7 font-extrabold">
                  {riceOffer.title}
                  <br />
                  {formatPaiseToInr(riceOffer.price_paise)}
                </span>
              </span>
              <img
                src={resolveProductImageUrl(riceOffer.title, riceOffer.category, riceOffer.image_url)}
                alt=""
                className="h-20 w-24 rounded-xl object-cover"
              />
            </button>
          ) : null}

          {veggieOffer ? (
            <button
              type="button"
              onClick={() => navigate(`${base}?view=category&cat=vegetables`)}
              className="flex h-[134px] w-[310px] shrink-0 items-center justify-between rounded-[24px] bg-brand p-4 text-left text-white"
            >
              <span>
                <span className="block text-[11px] font-extrabold tracking-wide">FRESH TODAY</span>
                <span className="mt-1.5 block text-[23px] leading-7 font-extrabold">
                  Veggies
                  <br />
                  20% off
                </span>
              </span>
              <img
                src={resolveProductImageUrl(veggieOffer.title, veggieOffer.category, veggieOffer.image_url)}
                alt=""
                className="h-20 w-24 rounded-xl object-cover"
              />
            </button>
          ) : null}
        </div>

        {categories.length > 0 ? (
        <section className="space-y-3">
          <SectionTitle>Categories</SectionTitle>
          <div className="grid grid-cols-4 gap-x-2.5 gap-y-3.5">
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => navigate(`${base}?view=category&cat=${cat.id}`)}
                className="flex flex-col items-center text-center"
              >
                <span className="aspect-square w-full overflow-hidden rounded-2xl border border-line bg-white">
                  <img src={cat.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                </span>
                <span className="mt-1.5 line-clamp-2 min-h-7 text-[11px] leading-4 font-semibold text-ink">
                  {cat.label}
                </span>
              </button>
            ))}
          </div>
        </section>
        ) : null}

        <section className="space-y-2">
          <SectionTitle
            action={
              <button
                type="button"
                onClick={() => navigate(`${base}?view=category&cat=all`)}
                className="text-[12px] font-extrabold text-brand"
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
            <div className="rounded-2xl border border-line bg-white px-3">
              {savings.map((item) => (
                <ProductRow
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
          <section className="space-y-2">
            <SectionTitle
              action={
                <button
                  type="button"
                  onClick={() => navigate(`${base}?view=category&cat=all`)}
                  className="text-[12px] font-extrabold text-brand"
                >
                  See all
                </button>
              }
            >
              New in store
            </SectionTitle>
            <div className="rounded-2xl border border-line bg-white px-3">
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

function GroceryTileArt() {
  return (
    <svg width="96" height="48" viewBox="0 0 96 48" aria-hidden="true" className="self-end">
      <ellipse cx="48" cy="42" rx="38" ry="5" fill="#14261D" opacity=".12" />
      <rect x="18" y="12" width="26" height="26" rx="4" fill="#F6C343" stroke="#B7793A" strokeWidth="1.5" />
      <path d="M24 12l4-7h10l4 7" fill="none" stroke="#B7793A" strokeWidth="1.5" />
      <rect x="52" y="16" width="22" height="22" rx="5" fill="#fff" stroke="#2B6CB0" strokeWidth="2" />
      <path d="M58 16v-5h10v5" fill="#2B6CB0" />
    </svg>
  );
}

function FoodTileArt() {
  return (
    <svg width="96" height="48" viewBox="0 0 96 48" aria-hidden="true" className="self-end">
      <ellipse cx="48" cy="42" rx="38" ry="5" fill="#14261D" opacity=".12" />
      <path d="M14 28h44c0 13-9 18-22 18S14 41 14 28z" fill="#9C4221" />
      <path d="M18 28c2-11 10-16 18-16s16 5 18 16z" fill="#F6AD55" />
      <circle cx="29" cy="22" r="2.5" fill="#C53030" />
      <circle cx="39" cy="20" r="2" fill="#38A169" />
      <path d="M58 30l14-20" stroke="#B7793A" strokeWidth="2.5" />
    </svg>
  );
}
