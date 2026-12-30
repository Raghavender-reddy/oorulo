import { Minus, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Town } from '@/entities/town';
import { useLiveOffers } from '@/features/offers';
import { computeBill, useCartStore, type BillSummary, type CartItem, type CartKind } from '@/features/cart';
import { formatPaiseToInr } from '@/shared/lib/format';
import { resolveProductImageUrl } from '@/shared/lib/productImages';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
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
  const {
    shop,
    items,
    couponCode,
    couponDiscountPaise,
    applyCoupon,
    clearCoupon,
    updateQty,
    removeItem,
    syncLine,
    setCheckoutKind,
  } = useCartStore();
  const [promoInput, setPromoInput] = useState(couponCode ?? '');
  const [couponError, setCouponError] = useState<string | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const hours = useServiceHours();
  const { checks } = useCartCheck(items, town.id);

  // Two separate carts: each one is its own order with its own fee, minimum and offer.
  const grocery = items.filter((item) => !isFoodLine(item));
  const food = items.filter(isFoodLine);
  const liveOffers = useLiveOffers(town.id);
  const totals = computeBill({
    items,
    shop,
    platformConfig: hours.config,
    townFreeDeliveryAbovePaise: town.free_delivery_above_paise ?? 0,
    couponDiscountPaise,
    liveOffers,
  });
  const minOrderPaise = hours.config.minOrderPaise;
  const hubClosed = store.hub ? !store.hub.is_open : false;
  const freeDeliveryThreshold = totals.freeDeliveryThresholdPaise;

  const summarise = (rows: CartItem[], kind: CartKind) => {
    const t = computeBill({
      items: rows,
      shop,
      platformConfig: hours.config,
      townFreeDeliveryAbovePaise: town.free_delivery_above_paise ?? 0,
      couponDiscountPaise,
      liveOffers,
    });
    const closed = !hours.open || (kind === 'grocery' && hubClosed);
    const shortfallPaise = t.shortfallPaise;
    const blocked = rows.some((item) => {
      const status = checks.get(item.listingId)?.status;
      return status === 'unavailable' || status === 'restaurant_closed' || status === 'stock_changed';
    });
    return { t, offerPaise: t.offerDiscountPaise, closed, shortfallPaise, blocked, canCheckout: rows.length > 0 && shortfallPaise === 0 && !closed && !blocked };
  };
  const groceryInfo = summarise(grocery, 'grocery');
  const foodInfo = summarise(food, 'food');
  const closed = !hours.open || hubClosed;

  const checkout = (kind: CartKind) => {
    setCheckoutKind(kind);
    navigate(`/t/${town.slug}/address`);
  };

  const handleApplyCoupon = async (e: FormEvent) => {
    e.preventDefault();
    const code = promoInput.trim().toUpperCase();
    if (!code) {
      setCouponError('Enter a coupon code.');
      return;
    }
    setCouponError(null);
    setValidatingCoupon(true);
    try {
      if (isSupabaseConfigured()) {
        const { data, error } = await getSupabaseClient().rpc('validate_coupon_atomic', {
          p_code: code,
          p_subtotal_paise: totals.subtotalPaise,
        });
        if (!error && data && typeof data === 'object') {
          const res = data as { valid?: boolean; reason?: string; discount_paise?: number };
          if (res.valid && typeof res.discount_paise === 'number') {
            applyCoupon(code, res.discount_paise);
            setPromoInput(code);
            return;
          }
          if (res.valid === false) {
            setCouponError(res.reason ?? 'Coupon not applicable');
            return;
          }
        }
      }
      setCouponError('Coupon not found or inactive');
    } finally {
      setValidatingCoupon(false);
    }
  };

  const suggestions = store.listings
    .filter(
      (item) =>
        !items.some((row) => row.listingId === item.id) &&
        (item.listing_type === 'SERVICE' || item.stock_qty > 0),
    )
    .slice(0, 2);

  const goShopping = () => navigate(`/t/${town.slug}`);

  if (items.length === 0) {
    return (
      <CustomerScreen>
        <ScreenHeader title="Your cart" subtitle="0 items" />
        <div className="px-4 py-8 md:mx-auto md:max-w-lg md:py-16">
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

      <div className="space-y-4 px-4 py-4 md:mt-5 md:grid md:grid-cols-[minmax(0,1.45fr)_minmax(280px,0.85fr)] md:items-start md:gap-6 md:space-y-0 md:px-0 md:py-0">
        <div className="space-y-4">
          {closed ? (
            <div className="rounded-[14px] bg-warn-bg px-3 py-2.5 text-[12px] font-bold text-warn-ink">
              The store is closed now. Your cart is saved. Orders open at {hours.opensAtLabel}.
            </div>
          ) : null}

          {freeDeliveryThreshold > 0 ? (
            <div className="rounded-[14px] bg-tint px-3 py-2 text-center text-[12px] font-bold text-brand">
              {totals.deliveryFeePaise === 0
                ? 'You unlocked FREE Delivery on this order!'
                : `Add ${formatPaiseToInr(Math.max(0, freeDeliveryThreshold - totals.subtotalPaise))} more to unlock FREE Delivery`}
            </div>
          ) : null}

          <div className="rounded-2xl border border-dashed border-line bg-white px-3.5 py-3">
            {couponCode && couponDiscountPaise > 0 ? (
              <div className="flex items-center justify-between gap-2 text-xs">
                <p className="m-0 font-extrabold text-ink">
                  {couponCode} applied ·{' '}
                  <span className="text-cta">-{formatPaiseToInr(couponDiscountPaise)}</span>
                </p>
                <button
                  type="button"
                  onClick={clearCoupon}
                  className="font-bold text-error hover:underline"
                >
                  Remove
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void handleApplyCoupon(e)} className="space-y-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={promoInput}
                    onChange={(e) => {
                      setPromoInput(e.target.value);
                      setCouponError(null);
                    }}
                    placeholder="Coupon code"
                    aria-label="Coupon code"
                    className="min-w-0 flex-1 rounded-xl border border-line px-3 py-1.5 text-xs uppercase text-ink focus:border-brand focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={validatingCoupon}
                    className="rounded-xl bg-brand px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                  >
                    {validatingCoupon ? '...' : 'Apply'}
                  </button>
                </div>
                {couponError ? (
                  <p role="alert" className="m-0 text-[11px] font-medium text-error">
                    {couponError}
                  </p>
                ) : null}
              </form>
            )}
          </div>

          <div
            className={
              grocery.length > 0 && food.length > 0
                ? 'space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4 lg:space-y-0'
                : 'space-y-4'
            }
          >
            {grocery.length > 0 ? (
              <OrderCart
                title="GROCERY ORDER"
                rows={grocery}
                kind="grocery"
                info={groceryInfo}
                minOrderPaise={minOrderPaise}
                checks={checks}
                onQty={updateQty}
                onRemove={removeItem}
                onSync={syncLine}
                onCheckout={checkout}
                hoursLabel={hours.opensAtLabel}
              />
            ) : null}

            {food.length > 0 ? (
              <OrderCart
                title={`RESTAURANT ORDER${food[0]?.shopName ? ` · ${food[0].shopName.toUpperCase()}` : ''}`}
                rows={food}
                kind="food"
                info={foodInfo}
                minOrderPaise={minOrderPaise}
                checks={checks}
                onQty={updateQty}
                onRemove={removeItem}
                onSync={syncLine}
                onCheckout={checkout}
                hoursLabel={hours.opensAtLabel}
              />
            ) : null}
          </div>

          {grocery.length > 0 && food.length > 0 ? (
            <p className="m-0 rounded-[14px] bg-tint px-3 py-2 text-[12px] font-extrabold text-brand">
              Groceries and restaurant food are separate orders. Each has its own delivery, tracking, cancel and refund.
            </p>
          ) : null}
        </div>

        <aside className="space-y-4 md:sticky md:top-20">
          {suggestions.length > 0 ? (
            <section className="space-y-2 md:rounded-2xl md:border md:border-line md:bg-white md:p-4 md:shadow-2xs">
              <h2 className="text-[15px] font-extrabold text-ink">Forgot something?</h2>
              <div className="grid grid-cols-2 gap-2.5 md:grid-cols-1">
                {suggestions.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(`/t/${town.slug}?view=product&id=${item.id}`)}
                    className="flex items-center gap-2.5 rounded-2xl border border-line bg-white p-2.5 text-left transition hover:border-brand/40 hover:bg-tint/40"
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

          <div className="hidden md:block">
            <SecondaryButton onClick={goShopping}>Keep shopping</SecondaryButton>
          </div>
        </aside>
      </div>

      <div className="sticky bottom-2 z-30 space-y-2 px-4 pb-2 md:hidden">
        <SecondaryButton onClick={goShopping}>Keep shopping</SecondaryButton>
      </div>
    </CustomerScreen>
  );
}

interface OrderInfo {
  readonly t: BillSummary;
  readonly offerPaise: number;
  readonly closed: boolean;
  readonly shortfallPaise: number;
  readonly blocked: boolean;
  readonly canCheckout: boolean;
}

function OrderCart({
  title,
  rows,
  kind,
  info,
  minOrderPaise,
  checks,
  onQty,
  onRemove,
  onSync,
  onCheckout,
  hoursLabel,
}: {
  readonly title: string;
  readonly rows: readonly CartItem[];
  readonly kind: CartKind;
  readonly info: OrderInfo;
  readonly minOrderPaise: number;
  readonly checks: Map<string, LineCheck>;
  readonly onQty: (listingId: string, qty: number) => void;
  readonly onRemove: (listingId: string) => void;
  readonly onSync: (listingId: string, patch: { pricePaise?: number; stockQty?: number }) => void;
  readonly onCheckout: (kind: CartKind) => void;
  readonly hoursLabel: string;
}) {
  const { t, offerPaise, closed, shortfallPaise, blocked, canCheckout } = info;
  return (
    <section aria-label={title} className="space-y-3">
      <div className="overflow-hidden rounded-2xl border border-line bg-white">
        <p className="border-b border-line bg-tint px-3 py-2 text-[10px] font-extrabold tracking-wide text-brand">
          {title}
        </p>
        <div className="divide-y divide-line px-3">
          {rows.map((item) => (
            <CartLine
              key={item.listingId}
              item={item}
              check={checks.get(item.listingId)}
              onQty={onQty}
              onRemove={onRemove}
              onSync={onSync}
            />
          ))}
        </div>
        <div className="border-t border-line px-3">
          <div className="flex items-center justify-between py-2.5 text-sm">
            <span className="text-muted">Items</span>
            <span className="font-extrabold text-ink">{formatPaiseToInr(t.subtotalPaise)}</span>
          </div>
          <div className="flex items-center justify-between border-t border-line py-2.5 text-sm">
            <span className="text-muted">Delivery</span>
            <span className="font-extrabold text-ink">{formatPaiseToInr(t.deliveryFeePaise)}</span>
          </div>
          {t.appliedDiscountPaise > 0 ? (
            <div className="flex items-center justify-between border-t border-line py-2.5 text-sm">
              <span className="text-muted">
                {t.stackedDiscounts
                  ? 'Offer + Coupon'
                  : t.couponDiscountPaise >= t.offerDiscountPaise && t.couponDiscountPaise > 0
                    ? 'Coupon discount'
                    : 'Offer discount'}
              </span>
              <span className="font-extrabold text-brand">-{formatPaiseToInr(t.appliedDiscountPaise)}</span>
            </div>
          ) : offerPaise > 0 ? (
            <div className="flex items-center justify-between border-t border-line py-2.5 text-sm">
              <span className="text-muted">Offer</span>
              <span className="font-extrabold text-brand">-{formatPaiseToInr(offerPaise)}</span>
            </div>
          ) : null}
          <div className="flex items-center justify-between border-t border-line py-2.5 text-base">
            <span className="font-extrabold text-ink">To pay</span>
            <span className="font-extrabold text-ink">{formatPaiseToInr(t.totalPaise)}</span>
          </div>
        </div>
      </div>
      {shortfallPaise > 0 ? (
        <div className="rounded-[14px] bg-gold px-3 py-2.5 text-[12px] font-bold text-ink">
          Add {formatPaiseToInr(shortfallPaise)} more. Minimum order is {formatPaiseToInr(minOrderPaise)}.
        </div>
      ) : null}
      <PrimaryButton disabled={!canCheckout} onClick={() => onCheckout(kind)}>
        {closed
          ? `Closed now. Opens at ${hoursLabel}`
          : blocked
            ? 'Fix the items marked above'
            : shortfallPaise > 0
              ? `Add ${formatPaiseToInr(shortfallPaise)} more to continue`
              : kind === 'food'
                ? 'Checkout restaurant order →'
                : 'Checkout grocery order →'}
      </PrimaryButton>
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
        {item.listingType === 'PRODUCT' && item.stockQty > 0 && item.stockQty <= 5 ? (
          <p className="m-0 mt-0.5 text-[11px] font-extrabold text-warn-ink">
            {item.qty >= item.stockQty ? `Max ${item.stockQty} available` : `Only ${item.stockQty} left`}
          </p>
        ) : null}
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
