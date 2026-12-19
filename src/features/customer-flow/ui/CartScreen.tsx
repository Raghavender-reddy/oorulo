import { Minus, Plus, Trash2 } from 'lucide-react';
import { type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Town } from '@/entities/town';
import { cartDiscountPaise, useLiveOffers } from '@/features/offers';
import { computeCartTotals, useCartStore, type CartItem } from '@/features/cart';
import { formatPaiseToInr } from '@/shared/lib/format';
import { resolveProductImageUrl } from '@/shared/lib/productImages';
import { LoadingRegion, Skeleton } from '@/shared/ui/Skeleton';
import { isFoodLine, useCartCheck, type LineCheck } from '../model/useCartCheck';
import { useServiceHours } from '../model/useServiceHours';
import { useStorefront } from '../model/useStorefront';
import {
  CustomerScreen,
  EmptyState,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
} from './kit';

export function CartScreen({ town }: { readonly town: Town }) {
  const navigate = useNavigate();
  const store = useStorefront(town);
  const { shop, items, updateQty, removeItem, syncLine } = useCartStore();
  const hours = useServiceHours();
  const { checks } = useCartCheck(items);

  // Fee and minimum come from platform_settings, the same values the server uses.
  const totals = computeCartTotals(items, shop, hours.config);
  const offerPaise = cartDiscountPaise(totals.subtotalPaise, useLiveOffers(town.id));
  const grocery = items.filter((item) => !isFoodLine(item));
  const food = items.filter(isFoodLine);
  const closed = (store.hub ? !store.hub.is_open : false) || !hours.open;
  const minOrderPaise = hours.config.minOrderPaise;
  const shortfallPaise = Math.max(0, minOrderPaise - totals.subtotalPaise);
  const blocked = items.some((item) => {
    const status = checks.get(item.listingId)?.status;
    return status === 'unavailable' || status === 'restaurant_closed' || status === 'stock_changed';
  });
  const canCheckout = totals.itemCount > 0 && shortfallPaise === 0 && !closed && !blocked;

  const suggestions = store.listings
    .filter((item) => !items.some((row) => row.listingId === item.id))
    .slice(0, 2);

  const goShopping = () => navigate(`/t/${town.slug}`);

  if (items.length === 0) {
    return (
      <CustomerScreen>
        <ScreenHeader title="Your cart" subtitle="0 items" />
        <div className="px-4 py-8">
          <EmptyState
            title="Your cart is empty"
            body="Add groceries or food to start."
            action={<PrimaryButton onClick={goShopping}>Start shopping</PrimaryButton>}
          />
        </div>
      </CustomerScreen>
    );
  }

  if (store.isLoading) {
    return (
      <CustomerScreen>
        <ScreenHeader title="Your cart" subtitle={`${totals.itemCount} ${totals.itemCount === 1 ? 'item' : 'items'}`} />
        <LoadingRegion label="Loading cart…" className="space-y-4 px-4 py-4">
          <div className="space-y-2 rounded-2xl border border-line bg-white p-3">
            {Array.from({ length: Math.max(2, items.length) }, (_, index) => (
              <div key={index} className="flex items-center gap-3 py-2">
                <Skeleton className="h-14 w-14 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-3 w-2/3 rounded-full" />
                  <Skeleton className="h-2.5 w-1/3 rounded-full" />
                </div>
                <Skeleton className="h-8 w-20 shrink-0 rounded-lg" />
              </div>
            ))}
          </div>
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-11 w-full rounded-xl" />
        </LoadingRegion>
      </CustomerScreen>
    );
  }

  return (
    <CustomerScreen>
      <ScreenHeader
        title="Your cart"
        subtitle={`${totals.itemCount} ${totals.itemCount === 1 ? 'item' : 'items'}`}
      />

      <div className="space-y-4 px-4 py-4">
        {closed ? (
          <div className="rounded-[14px] bg-warn-bg px-3 py-2.5 text-[12px] font-bold text-warn-ink">
            The store is closed now. Your cart is saved. Orders open at {hours.opensAtLabel}.
          </div>
        ) : null}

        {grocery.length > 0 ? (
          <DeliveryGroup title="DELIVERY 1 · GROCERY">
            {grocery.map((item) => (
              <CartLine
                key={item.listingId}
                item={item}
                check={checks.get(item.listingId)}
                onQty={updateQty}
                onRemove={removeItem}
                onSync={syncLine}
              />
            ))}
          </DeliveryGroup>
        ) : null}

        {food.length > 0 ? (
          <DeliveryGroup title="DELIVERY 2 · FOOD">
            {food.map((item) => (
              <CartLine
                key={item.listingId}
                item={item}
                check={checks.get(item.listingId)}
                onQty={updateQty}
                onRemove={removeItem}
                onSync={syncLine}
              />
            ))}
          </DeliveryGroup>
        ) : null}

        {grocery.length > 0 && food.length > 0 ? (
          <p className="m-0 rounded-[14px] bg-tint px-3 py-2 text-[12px] font-extrabold text-brand">
            2 deliveries, one fee. Groceries and food arrive separately and you pay delivery once.
          </p>
        ) : null}

        {shortfallPaise > 0 ? (
          <div className="rounded-[14px] bg-gold px-3 py-2.5 text-[12px] font-bold text-ink">
            Add {formatPaiseToInr(shortfallPaise)} more. Minimum order is{' '}
            {formatPaiseToInr(minOrderPaise)}.
          </div>
        ) : null}

        <section className="rounded-2xl border border-line bg-white px-3">
          <div className="flex items-center justify-between py-3 text-sm">
            <span className="text-muted">Items</span>
            <span className="font-extrabold text-ink">
              {formatPaiseToInr(totals.subtotalPaise)}
            </span>
          </div>
          <div className="flex items-center justify-between border-t border-line py-3 text-sm">
            <span className="text-muted">Delivery (one fee)</span>
            <span className="font-extrabold text-ink">
              {formatPaiseToInr(totals.deliveryFeePaise)}
            </span>
          </div>
          {offerPaise > 0 ? (
            <div className="flex items-center justify-between border-t border-line py-3 text-sm">
              <span className="text-muted">Offer</span>
              <span className="font-extrabold text-brand">-{formatPaiseToInr(offerPaise)}</span>
            </div>
          ) : null}
          <div className="flex items-center justify-between border-t border-line py-3 text-base">
            <span className="font-extrabold text-ink">To pay</span>
            <span className="font-extrabold text-ink">
              {formatPaiseToInr(totals.totalPaise - offerPaise)}
            </span>
          </div>
        </section>

        {shortfallPaise === 0 ? (
          <p className="flex items-center gap-1.5 text-[12px] font-bold text-cta">
            Above {formatPaiseToInr(minOrderPaise)} minimum
          </p>
        ) : null}

        {suggestions.length > 0 ? (
          <section className="space-y-2">
            <h2 className="text-[15px] font-extrabold text-ink">Forgot something?</h2>
            <div className="grid grid-cols-2 gap-2.5">
              {suggestions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(`/t/${town.slug}?view=product&id=${item.id}`)}
                  className="flex items-center gap-2.5 rounded-2xl border border-line bg-white p-2.5 text-left"
                >
                  <img
                    src={resolveProductImageUrl(item.title, item.category, item.image_url)}
                    alt=""
                    className="h-14 w-14 shrink-0 rounded-xl border border-line object-cover"
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-[12px] font-extrabold text-ink">
                      {item.title}
                    </span>
                    <span className="block text-[10px] text-muted">{item.unit_label}</span>
                    <span className="mt-0.5 block text-[12px] font-extrabold text-ink">
                      {formatPaiseToInr(item.price_paise)}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </div>

      <div className="sticky bottom-2 z-30 space-y-2 px-4 pb-2">
        <PrimaryButton
          disabled={!canCheckout}
          onClick={() => {
            if (canCheckout) {
              navigate(`/t/${town.slug}/address`);
            }
          }}
        >
          {closed
            ? 'Store closed'
            : blocked
              ? 'Fix the items marked above'
              : shortfallPaise > 0
                ? `Add ${formatPaiseToInr(shortfallPaise)} more to continue`
                : 'Continue to checkout →'}
        </PrimaryButton>
        <SecondaryButton onClick={goShopping}>Keep shopping</SecondaryButton>
      </div>
    </CustomerScreen>
  );
}

function DeliveryGroup({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-white">
      <p className="border-b border-line bg-tint px-3 py-2 text-[10px] font-extrabold tracking-wide text-brand">
        {title}
      </p>
      <div className="divide-y divide-line px-3">{children}</div>
    </section>
  );
}

function CartLine({
  item,
  check,
  onQty,
  onRemove,
  onSync,
}: {
  readonly item: CartItem;
  readonly check?: LineCheck;
  readonly onQty: (listingId: string, qty: number) => void;
  readonly onRemove: (listingId: string) => void;
  readonly onSync: (listingId: string, patch: { pricePaise?: number; stockQty?: number }) => void;
}) {
  const status = check?.status ?? 'ok';
  const flagged = status === 'unavailable' || status === 'restaurant_closed';
  return (
    <div className="py-3">
    <div className={`flex items-center gap-3 ${flagged ? 'opacity-60' : ''}`}>
      <img
        src={item.imageUrl ?? '/images/grocery/welcome-basket.webp'}
        alt=""
        className="h-12 w-12 shrink-0 rounded-xl border border-line object-cover"
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-extrabold text-ink">{item.title}</p>
        <p className="text-[11px] text-muted">{item.unitLabel}</p>
        <p className="mt-0.5 text-[12px] font-extrabold text-ink">
          {formatPaiseToInr(item.pricePaise * item.qty)}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <div className="inline-flex h-9 items-center overflow-hidden rounded-[10px] border border-brand/30 bg-white text-brand">
          <button
            type="button"
            onClick={() => onQty(item.listingId, item.qty - 1)}
            aria-label={`Decrease ${item.title}`}
            className="flex h-9 w-8 items-center justify-center"
          >
            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span className="min-w-6 text-center text-xs font-extrabold tabular-nums">
            {item.qty}
          </span>
          <button
            type="button"
            disabled={item.listingType === 'PRODUCT' && item.qty >= item.stockQty}
            onClick={() => onQty(item.listingId, item.qty + 1)}
            aria-label={`Increase ${item.title}`}
            className="flex h-9 w-8 items-center justify-center disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => onRemove(item.listingId)}
          aria-label={`Remove ${item.title}`}
          className="flex h-9 w-8 items-center justify-center text-muted hover:text-error"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
    {status !== 'ok' && check ? (
      <div
        role="status"
        className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-warn-bg px-3 py-2 text-[11px] font-bold text-warn-ink"
      >
        <span>
          {status === 'price_changed' && check.newPricePaise !== undefined
            ? `Price changed: ${formatPaiseToInr(item.pricePaise)} → ${formatPaiseToInr(check.newPricePaise)}`
            : check.note}
        </span>
        {status === 'price_changed' && check.newPricePaise !== undefined ? (
          <button
            type="button"
            onClick={() => onSync(item.listingId, { pricePaise: check.newPricePaise })}
            className="font-extrabold text-brand underline"
          >
            Update price
          </button>
        ) : null}
        {status === 'stock_changed' && check.availableQty !== undefined ? (
          <button
            type="button"
            onClick={() =>
              onSync(item.listingId, {
                stockQty: check.availableQty,
                pricePaise: check.newPricePaise,
              })
            }
            className="font-extrabold text-brand underline"
          >
            Set to {check.availableQty}
          </button>
        ) : null}
        {status === 'unavailable' || status === 'restaurant_closed' ? (
          <button
            type="button"
            onClick={() => onRemove(item.listingId)}
            className="font-extrabold text-error underline"
          >
            Remove
          </button>
        ) : null}
      </div>
    ) : null}
    </div>
  );
}
