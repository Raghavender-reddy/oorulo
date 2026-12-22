import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Minus,
  Plus,
  RefreshCw,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  computeCartTotals,
  computeMultiCategoryCartSummary,
  useCartStore,
} from '@/features/cart';
import { CheckoutModal } from '@/features/checkout';
import { useTownContext } from '@/features/town-discovery';
import { listingRepository } from '@/shared/config/container';
import { formatPaiseToInr } from '@/shared/lib/format';
import { resolveProductImageUrl } from '@/shared/lib/productImages';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';

export function CartDrawer() {
  const {
    shop,
    items,
    couponCode,
    couponDiscountPaise,
    applyCoupon,
    clearCoupon,
    isDrawerOpen,
    setDrawerOpen,
    updateQty,
    removeItem,
    reconcileWithListings,
    clearCart,
  } = useCartStore();
  const { activeTown } = useTownContext();
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [promoInput, setPromoInput] = useState(couponCode ?? '');
  const [couponError, setCouponError] = useState<string | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [recheckNotices, setRecheckNotices] = useState<string[]>([]);
  const [isRechecking, setRechecking] = useState(false);

  useEffect(() => {
    if (!isDrawerOpen || !shop?.id || shop.id.startsWith('template-') || items.length === 0) {
      return;
    }

    let cancelled = false;
    setRechecking(true);

    void listingRepository.listShopListings(shop.id, true).then((res) => {
      if (cancelled) {
        return;
      }
      setRechecking(false);
      if (res.ok) {
        const warnings = reconcileWithListings(res.value);
        setRecheckNotices(warnings);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isDrawerOpen, shop?.id, items.length, reconcileWithListings]);

  const totals = computeCartTotals(items, shop);
  const multiSummary = computeMultiCategoryCartSummary(items, shop, couponDiscountPaise);
  const hasUnavailableItem = items.some((item) => item.unavailable);
  const townName = activeTown?.name ?? 'Green Park Colony';
  const handlingChargePaise = items.length > 0 ? 200 : 0;
  const storeDiscountPaise = Math.round((totals.subtotalPaise * 0.14) / 100) * 100;
  const finalPayablePaise = Math.max(
    0,
    multiSummary.totalPaise + handlingChargePaise,
  );
  const freeDeliveryThreshold = shop?.freeDeliveryAbovePaise || 19900;
  const freeDeliveryUnlocked = totals.deliveryFeePaise === 0;
  const remainingForFreePaise = Math.max(0, freeDeliveryThreshold - totals.subtotalPaise);

  const handleApplyCouponCode = async (rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    if (!code) return;
    setCouponError(null);
    setValidatingCoupon(true);

    if (isSupabaseConfigured()) {
      try {
        const { data, error } = await getSupabaseClient().rpc('validate_coupon_atomic', {
          p_code: code,
          p_subtotal_paise: totals.subtotalPaise,
        });
        if (!error && data && typeof data === 'object') {
          const res = data as { valid?: boolean; reason?: string; discount_paise?: number };
          if (res.valid && typeof res.discount_paise === 'number') {
            applyCoupon(code, res.discount_paise);
            setPromoInput(code);
            setValidatingCoupon(false);
            return;
          }
          if (res.valid === false) {
            setCouponError(res.reason ?? 'Coupon not applicable');
            setValidatingCoupon(false);
            return;
          }
        }
      } catch {
        // Fallback below if migration 007 RPC is not yet deployed
      }
    }

    // Local fallback validation matching seeded coupons
    if (code === 'OORU10' && totals.subtotalPaise >= 19900) {
      applyCoupon('OORU10', Math.min(10000, Math.round(totals.subtotalPaise * 0.1)));
    } else if ((code === 'OORU50' || code === 'OORU100') && totals.subtotalPaise >= 19900) {
      applyCoupon(code, 5000);
    } else {
      setCouponError('Invalid code or minimum order ₹199 not met');
    }
    setValidatingCoupon(false);
  };

  const handleCouponSubmit = (e: FormEvent) => {
    e.preventDefault();
    void handleApplyCouponCode(promoInput);
  };

  return (
    <>
      {isDrawerOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Your Cart"
          className="fixed inset-0 z-50 flex justify-end bg-ink/50"
        >
          <div className="flex h-full w-full max-w-md flex-col bg-tint shadow-2xl md:max-w-lg">
            {/* Template A Header */}
            <header className="flex items-center justify-between border-b border-line bg-white px-4 py-3.5 pt-[calc(0.875rem+env(safe-area-inset-top))]">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Back from cart"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-ink hover:bg-tint"
                >
                  <ArrowLeft className="h-5 w-5" aria-hidden="true" />
                </button>
                <div>
                  <h2 className="text-base font-extrabold text-[var(--color-brand)]">Your Cart</h2>
                  <p className="text-[11px] font-medium text-muted">
                    {totals.itemCount} {totals.itemCount === 1 ? 'item' : 'items'} • 15 MINS
                    delivery to {townName}
                  </p>
                </div>
              </div>

              {items.length > 0 ? (
                <button
                  type="button"
                  onClick={clearCart}
                  aria-label="Clear basket"
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-muted hover:bg-error-bg hover:text-error"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear
                </button>
              ) : null}
            </header>

            {/* Mint Free Delivery Celebration Bar */}
            {items.length > 0 ? (
              <div className="bg-tint px-4 py-2 text-center text-[11px] font-bold text-[var(--color-brand)]">
                {freeDeliveryUnlocked
                  ? `You unlocked FREE Delivery! • ${formatPaiseToInr(4200 + storeDiscountPaise)} saved on this order`
                  : `Add ${formatPaiseToInr(remainingForFreePaise)} more to unlock FREE Delivery`}
              </div>
            ) : null}

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {items.length === 0 ? (
                <div className="rounded-2xl border border-line bg-white py-16 text-center">
                  <ShoppingBag className="mx-auto h-10 w-10 text-muted/60" aria-hidden="true" />
                  <p className="mt-3 text-sm font-bold text-ink">Your cart is empty</p>
                  <p className="mt-1 text-xs text-muted">
                    Add groceries or daily essentials for 15-minute delivery.
                  </p>
                </div>
              ) : (
                <>
                  {isRechecking ? (
                    <div className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-[11px] font-medium text-muted">
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      Checking latest stock &amp; prices…
                    </div>
                  ) : null}

                  {recheckNotices.length > 0 ? (
                    <div className="rounded-xl border border-warn-ink/25 bg-warn-bg p-3 text-xs text-warn-ink">
                      <p className="flex items-center gap-1.5 font-semibold">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        Basket updated from live store inventory
                      </p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
                        {recheckNotices.map((notice) => (
                          <li key={notice}>{notice}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {/* Cart Items Card */}
                  <div className="divide-y divide-line rounded-2xl border border-line bg-white px-3.5">
                    {items.map((item) => {
                      const approxMrp = Math.round(item.pricePaise * 1.25);
                      return (
                        <div key={item.listingId} className="flex items-center gap-3 py-3.5">
                          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-line bg-white p-1">
                            <img
                              src={resolveProductImageUrl(
                                item.title,
                                item.listingType,
                                item.imageUrl,
                              )}
                              alt={item.title}
                              className="h-full w-full object-contain"
                            />
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-extrabold text-ink">
                              {item.title}
                            </p>
                            <p className="text-xs font-medium text-muted">{item.unitLabel}</p>
                            {item.unavailable ? (
                              <span className="mt-1 inline-block rounded bg-error-bg px-1.5 py-0.5 text-[10px] font-bold text-error">
                                Out of stock
                              </span>
                            ) : null}
                          </div>

                          <div className="flex shrink-0 flex-col items-end gap-1.5">
                            <div className="flex items-baseline gap-1.5">
                              <span className="text-sm font-extrabold text-ink">
                                {formatPaiseToInr(item.pricePaise * item.qty)}
                              </span>
                              <span className="text-[11px] text-muted/60 line-through">
                                {formatPaiseToInr(approxMrp * item.qty)}
                              </span>
                            </div>

                            <div className="inline-flex h-8 items-center rounded-lg bg-[var(--color-brand)] px-1 text-white shadow-2xs">
                              <button
                                type="button"
                                onClick={() =>
                                  item.qty <= 1
                                    ? removeItem(item.listingId)
                                    : updateQty(item.listingId, item.qty - 1)
                                }
                                aria-label={`Decrease ${item.title}`}
                                className="flex h-7 w-7 items-center justify-center rounded hover:bg-white/15"
                              >
                                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <span className="min-w-[20px] text-center text-xs font-extrabold">
                                {item.qty}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateQty(item.listingId, item.qty + 1)}
                                aria-label={`Increase ${item.title}`}
                                className="flex h-7 w-7 items-center justify-center rounded hover:bg-white/15"
                              >
                                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Promo Coupon Validation Card */}
                  <div className="space-y-2.5 rounded-2xl border border-dashed border-line bg-white px-3.5 py-3 shadow-2xs">
                    {couponCode && multiSummary.discountPaise > 0 ? (
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <BadgeCheck
                            className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-cta)]"
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-ink">
                              {couponCode} applied! •{' '}
                              <span className="text-[var(--color-cta)]">
                                Savings of {formatPaiseToInr(multiSummary.discountPaise)}
                              </span>
                            </p>
                            <p className="text-[11px] text-muted">
                              Validated against Mana Oori coupon rules
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={clearCoupon}
                          className="shrink-0 border-l border-dashed border-line pl-3 text-xs font-bold text-error hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    ) : (
                      <form onSubmit={handleCouponSubmit} className="space-y-2">
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={promoInput}
                            onChange={(e) => setPromoInput(e.target.value)}
                            placeholder="Coupon code"
                            className="min-w-0 flex-1 rounded-xl border border-line px-3 py-1.5 text-xs uppercase text-ink focus:border-brand focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={validatingCoupon}
                            className="rounded-xl bg-[var(--color-brand)] px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                          >
                            {validatingCoupon ? '...' : 'Apply'}
                          </button>
                        </div>
                        {couponError ? (
                          <p className="text-[11px] font-medium text-error">{couponError}</p>
                        ) : null}
                      </form>
                    )}
                  </div>

                  {/* Bill Summary Card */}
                  <div className="rounded-2xl border border-line bg-white p-4 shadow-2xs">
                    <h3 className="text-sm font-extrabold text-ink">Bill Summary</h3>
                    {multiSummary.fulfillmentGroups.length > 1 ? (
                      <p className="mt-1 text-[11px] font-medium text-brand">
                        Multi-category order ({multiSummary.fulfillmentGroups.length} fulfillment groups)
                      </p>
                    ) : null}
                    <div className="mt-3 space-y-2 text-xs text-muted">
                      <div className="flex justify-between">
                        <span>Item Total</span>
                        <span className="font-semibold text-ink">
                          <span className="mr-1.5 text-muted/60 line-through">
                            {formatPaiseToInr(totals.subtotalPaise + storeDiscountPaise)}
                          </span>
                          {formatPaiseToInr(totals.subtotalPaise)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Store Discount</span>
                        <span className="font-bold text-[var(--color-cta)]">
                          -{formatPaiseToInr(storeDiscountPaise)}
                        </span>
                      </div>
                      {multiSummary.taxPaise > 0 ? (
                        <div className="flex justify-between">
                          <span>Estimated GST / Tax</span>
                          <span className="font-semibold text-ink">
                            {formatPaiseToInr(multiSummary.taxPaise)}
                          </span>
                        </div>
                      ) : null}
                      {multiSummary.discountPaise > 0 ? (
                        <div className="flex justify-between">
                          <span>Coupon Discount</span>
                          <span className="font-bold text-[var(--color-cta)]">
                            -{formatPaiseToInr(multiSummary.discountPaise)}
                          </span>
                        </div>
                      ) : null}
                      <div className="flex justify-between">
                        <span>Delivery Fee</span>
                        <span className="font-bold text-[var(--color-cta)]">
                          {freeDeliveryUnlocked ? (
                            <>
                              <span className="mr-1 text-muted/60 line-through">₹42</span>FREE
                            </>
                          ) : (
                            formatPaiseToInr(totals.deliveryFeePaise)
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Handling Charge</span>
                        <span className="font-semibold text-ink">
                          {formatPaiseToInr(handlingChargePaise)}
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-line pt-2.5 text-sm font-extrabold text-ink">
                        <span>Total to Pay</span>
                        <span>{formatPaiseToInr(finalPayablePaise)}</span>
                      </div>
                    </div>
                  </div>

                  {!totals.minOrderMet && shop ? (
                    <p className="rounded-xl bg-warn-bg px-3 py-2 text-[11px] font-medium text-warn-ink">
                      Minimum order for {shop.name} is {formatPaiseToInr(shop.minOrderPaise)}.
                    </p>
                  ) : null}

                  {hasUnavailableItem ? (
                    <p className="rounded-xl bg-error-bg px-3 py-2 text-[11px] font-medium text-error">
                      Remove out-of-stock items before checking out.
                    </p>
                  ) : null}
                </>
              )}
            </div>

            {shop && items.length > 0 ? (
              <div className="border-t border-line bg-white p-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  disabled={!totals.minOrderMet || hasUnavailableItem}
                  onClick={() => {
                    const rows = useCartStore.getState().items;
                    useCartStore.getState().setCheckoutKind(rows.length > 0 && rows.every((r) => r.serviceSlug === 'food') ? 'food' : 'grocery');
                    setCheckoutOpen(true);
                  }}
                  className="flex w-full items-center justify-between rounded-2xl bg-[var(--color-brand)] px-4 py-3 text-left text-white shadow-md transition hover:bg-[var(--color-cta)] disabled:opacity-50"
                >
                  <div>
                    <p className="text-xs font-extrabold tracking-wide">
                      {formatPaiseToInr(finalPayablePaise)} • {totals.itemCount}{' '}
                      {totals.itemCount === 1 ? 'ITEM' : 'ITEMS'} • VIEW BILL
                    </p>
                    <p className="text-[11px] text-tint">Delivering to {townName}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-sm font-extrabold">
                    Proceed to Pay <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </span>
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <CheckoutModal isOpen={checkoutOpen} onClose={() => setCheckoutOpen(false)} />
    </>
  );
}
