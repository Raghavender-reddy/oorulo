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
import { useEffect, useState } from 'react';
import { computeCartTotals, useCartStore } from '@/features/cart';
import { CheckoutModal } from '@/features/checkout';
import { useTownContext } from '@/features/town-discovery';
import { listingRepository } from '@/shared/config/container';
import { formatPaiseToInr } from '@/shared/lib/format';
import { resolveProductImageUrl } from '@/shared/lib/productImages';

export function CartDrawer() {
  const {
    shop,
    items,
    isDrawerOpen,
    setDrawerOpen,
    updateQty,
    removeItem,
    reconcileWithListings,
    clearCart,
  } = useCartStore();
  const { activeTown } = useTownContext();
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [couponApplied, setCouponApplied] = useState(true);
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
  const hasUnavailableItem = items.some((item) => item.unavailable);
  const townName = activeTown?.name ?? 'Green Park Colony';
  const couponEligible = totals.subtotalPaise >= 19900;
  const couponDiscountPaise = couponApplied && couponEligible ? 5000 : 0;
  const handlingChargePaise = items.length > 0 ? 200 : 0;
  const storeDiscountPaise = Math.round((totals.subtotalPaise * 0.14) / 100) * 100;
  const finalPayablePaise = Math.max(
    0,
    totals.totalPaise + handlingChargePaise - couponDiscountPaise,
  );
  const freeDeliveryThreshold = shop?.freeDeliveryAbovePaise || 19900;
  const freeDeliveryUnlocked = totals.deliveryFeePaise === 0;
  const remainingForFreePaise = Math.max(0, freeDeliveryThreshold - totals.subtotalPaise);

  return (
    <>
      {isDrawerOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Your Cart"
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/50"
        >
          <div className="flex h-full w-full max-w-md flex-col bg-[#f5faf7] shadow-2xl">
            {/* Template A Header */}
            <header className="flex items-center justify-between border-b border-slate-100 bg-white px-4 py-3.5 pt-[calc(0.875rem+env(safe-area-inset-top))]">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Back from cart"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100"
                >
                  <ArrowLeft className="h-5 w-5" aria-hidden="true" />
                </button>
                <div>
                  <h2 className="text-base font-extrabold text-[#144d29]">Your Cart</h2>
                  <p className="text-[11px] font-medium text-slate-500">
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
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear
                </button>
              ) : null}
            </header>

            {/* Mint Free Delivery Celebration Bar */}
            {items.length > 0 ? (
              <div className="bg-[#d7f1e1] px-4 py-2 text-center text-[11px] font-bold text-[#144d29]">
                {freeDeliveryUnlocked
                  ? `🎉 You unlocked FREE Delivery! • ${formatPaiseToInr(4200 + storeDiscountPaise)} saved on this order`
                  : `Add ${formatPaiseToInr(remainingForFreePaise)} more to unlock FREE Delivery`}
              </div>
            ) : null}

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {items.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white py-16 text-center">
                  <ShoppingBag className="mx-auto h-10 w-10 text-slate-300" aria-hidden="true" />
                  <p className="mt-3 text-sm font-bold text-slate-800">Your cart is empty</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Add groceries or daily essentials for 15-minute delivery.
                  </p>
                </div>
              ) : (
                <>
                  {isRechecking ? (
                    <div className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-[11px] font-medium text-slate-600">
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      Checking latest stock &amp; prices…
                    </div>
                  ) : null}

                  {recheckNotices.length > 0 ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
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
                  <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-3.5">
                    {items.map((item) => {
                      const approxMrp = Math.round(item.pricePaise * 1.25);
                      return (
                        <div key={item.listingId} className="flex items-center gap-3 py-3.5">
                          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-slate-100 bg-white p-1">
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
                            <p className="truncate text-sm font-extrabold text-slate-900">
                              {item.title}
                            </p>
                            <p className="text-xs font-medium text-slate-500">{item.unitLabel}</p>
                            {item.unavailable ? (
                              <span className="mt-1 inline-block rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                                Out of stock
                              </span>
                            ) : null}
                          </div>

                          <div className="flex shrink-0 flex-col items-end gap-1.5">
                            <div className="flex items-baseline gap-1.5">
                              <span className="text-sm font-extrabold text-slate-900">
                                {formatPaiseToInr(item.pricePaise * item.qty)}
                              </span>
                              <span className="text-[11px] text-slate-400 line-through">
                                {formatPaiseToInr(approxMrp * item.qty)}
                              </span>
                            </div>

                            <div className="inline-flex h-8 items-center rounded-lg bg-[#144d29] px-1 text-white shadow-2xs">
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

                  {/* Ticket Coupon Card */}
                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-dashed border-emerald-200 bg-white px-3.5 py-3 shadow-2xs">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <BadgeCheck
                        className="mt-0.5 h-5 w-5 shrink-0 text-[#16a34a]"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-slate-900">
                          {couponApplied && couponEligible
                            ? 'OORU100 applied! • '
                            : 'Apply OORU100 • '}
                          <span className="text-[#16a34a]">
                            {couponApplied && couponEligible
                              ? 'Savings of ₹50'
                              : 'Save ₹50 above ₹199'}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Flat ₹50 OFF on orders above ₹199
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setCouponApplied((v) => !v)}
                      className="shrink-0 border-l border-dashed border-slate-200 pl-3 text-xs font-bold text-[#144d29] hover:underline"
                    >
                      {couponApplied ? 'Remove' : 'Apply'}
                    </button>
                  </div>

                  {/* Bill Summary Card */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                    <h3 className="text-sm font-extrabold text-slate-900">Bill Summary</h3>
                    <div className="mt-3 space-y-2 text-xs text-slate-600">
                      <div className="flex justify-between">
                        <span>Item Total</span>
                        <span className="font-semibold text-slate-900">
                          <span className="mr-1.5 text-slate-400 line-through">
                            {formatPaiseToInr(totals.subtotalPaise + storeDiscountPaise)}
                          </span>
                          {formatPaiseToInr(totals.subtotalPaise)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Store Discount</span>
                        <span className="font-bold text-[#16a34a]">
                          -{formatPaiseToInr(storeDiscountPaise)}
                        </span>
                      </div>
                      {couponDiscountPaise > 0 ? (
                        <div className="flex justify-between">
                          <span>Coupon Discount</span>
                          <span className="font-bold text-[#16a34a]">
                            -{formatPaiseToInr(couponDiscountPaise)}
                          </span>
                        </div>
                      ) : null}
                      <div className="flex justify-between">
                        <span>Delivery Fee</span>
                        <span className="font-bold text-[#16a34a]">
                          {freeDeliveryUnlocked ? (
                            <>
                              <span className="mr-1 text-slate-400 line-through">₹42</span>FREE
                            </>
                          ) : (
                            formatPaiseToInr(totals.deliveryFeePaise)
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Handling Charge</span>
                        <span className="font-semibold text-slate-900">
                          {formatPaiseToInr(handlingChargePaise)}
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-slate-100 pt-2.5 text-sm font-extrabold text-slate-900">
                        <span>Total to Pay</span>
                        <span>{formatPaiseToInr(finalPayablePaise)}</span>
                      </div>
                    </div>
                  </div>

                  {!totals.minOrderMet && shop ? (
                    <p className="rounded-xl bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800">
                      Minimum order for {shop.name} is {formatPaiseToInr(shop.minOrderPaise)}.
                    </p>
                  ) : null}

                  {hasUnavailableItem ? (
                    <p className="rounded-xl bg-red-50 px-3 py-2 text-[11px] font-medium text-red-700">
                      Remove out-of-stock items before checking out.
                    </p>
                  ) : null}
                </>
              )}
            </div>

            {shop && items.length > 0 ? (
              <div className="border-t border-slate-200 bg-white p-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  disabled={!totals.minOrderMet || hasUnavailableItem}
                  onClick={() => setCheckoutOpen(true)}
                  className="flex w-full items-center justify-between rounded-2xl bg-[#144d29] px-4 py-3 text-left text-white shadow-md transition hover:bg-[#0f3d20] disabled:opacity-50"
                >
                  <div>
                    <p className="text-xs font-extrabold tracking-wide">
                      {formatPaiseToInr(finalPayablePaise)} • {totals.itemCount}{' '}
                      {totals.itemCount === 1 ? 'ITEM' : 'ITEMS'} • VIEW BILL
                    </p>
                    <p className="text-[11px] text-emerald-100">Delivering to {townName}</p>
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
