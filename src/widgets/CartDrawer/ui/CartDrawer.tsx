import { AlertTriangle, Minus, Plus, RefreshCw, ShoppingBag, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { computeCartTotals, useCartStore } from '@/features/cart';
import { CheckoutModal } from '@/features/checkout';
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
  const [checkoutOpen, setCheckoutOpen] = useState(false);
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

  return (
    <>
      {isDrawerOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Shopping cart"
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/50"
        >
          <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 pt-[calc(1rem+env(safe-area-inset-top))]">
              <div className="flex items-center gap-2">
                <ShoppingBag className="h-5 w-5 text-emerald-600" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-bold text-slate-900">Your Basket</h2>
                  {shop ? <p className="text-xs text-slate-500">{shop.name}</p> : null}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close basket"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {items.length === 0 ? (
                <div className="py-16 text-center">
                  <ShoppingBag className="mx-auto h-10 w-10 text-slate-300" />
                  <p className="mt-3 text-sm font-semibold text-slate-700">Your basket is empty</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Add products or bookable services from any shop in your town.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {isRechecking ? (
                    <div className="flex items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-[11px] font-medium text-slate-600">
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      Checking latest stock & prices…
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

                  {items.map((item) => (
                    <div
                      key={item.listingId}
                      className={`flex items-center gap-3 rounded-2xl border p-3 ${
                        item.unavailable
                          ? 'border-red-200 bg-red-50/50'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <img
                        src={resolveProductImageUrl(item.title, item.listingType, item.imageUrl)}
                        alt={item.title}
                        className="h-14 w-14 shrink-0 rounded-xl border border-slate-100 object-cover"
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-[#181725]">
                              {item.title}
                            </p>
                            <p className="text-xs text-[#7C7C7C]">
                              {item.unitLabel}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeItem(item.listingId)}
                            aria-label={`Remove ${item.title}`}
                            className="rounded-lg p-1 text-slate-400 hover:text-red-600"
                          >
                            <X className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>

                        {item.unavailable ? (
                          <span className="mt-1 inline-block rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                            Out of stock
                          </span>
                        ) : null}

                        <div className="mt-2 flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => updateQty(item.listingId, item.qty - 1)}
                              aria-label={`Decrease ${item.title}`}
                              className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50"
                            >
                              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <span className="w-5 text-center text-xs font-extrabold text-[#181725]">
                              {item.qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateQty(item.listingId, item.qty + 1)}
                              aria-label={`Increase ${item.title}`}
                              className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 text-[#53B175] hover:bg-emerald-50"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>

                          <span className="text-sm font-extrabold text-[#181725]">
                            {formatPaiseToInr(item.pricePaise * item.qty)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={clearCart}
                    className="text-xs font-semibold text-slate-500 hover:text-red-600"
                  >
                    Clear basket
                  </button>
                </div>
              )}
            </div>

            {shop && items.length > 0 ? (
              <div className="border-t border-slate-200 bg-slate-50 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
                <div className="space-y-1.5 text-xs text-slate-600">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span className="font-semibold text-slate-900">
                      {formatPaiseToInr(totals.subtotalPaise)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Delivery / Visit Fee</span>
                    <span className="font-semibold text-slate-900">
                      {totals.deliveryFeePaise === 0
                        ? 'Free'
                        : formatPaiseToInr(totals.deliveryFeePaise)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900">
                    <span>Total</span>
                    <span className="text-emerald-700">{formatPaiseToInr(totals.totalPaise)}</span>
                  </div>
                </div>

                {!totals.minOrderMet ? (
                  <p className="mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-800">
                    Minimum order for {shop.name} is {formatPaiseToInr(shop.minOrderPaise)}.
                  </p>
                ) : null}

                {hasUnavailableItem ? (
                  <p className="mt-2 rounded-lg bg-red-50 px-3 py-1.5 text-[11px] font-medium text-red-700">
                    Remove out-of-stock items before checking out.
                  </p>
                ) : null}

                <button
                  type="button"
                  disabled={!totals.minOrderMet || hasUnavailableItem}
                  onClick={() => {
                    setDrawerOpen(false);
                    setCheckoutOpen(true);
                  }}
                  className="mt-3 flex w-full items-center justify-between rounded-2xl bg-[#53B175] px-5 py-3.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#429a63] disabled:opacity-50"
                >
                  <span className="w-12" />
                  <span>
                    {totals.hasServiceItem ? 'Book Service' : 'Go to Checkout'}
                  </span>
                  <span className="rounded-md bg-[#489E67] px-2 py-0.5 text-xs font-extrabold">
                    {formatPaiseToInr(totals.totalPaise)}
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
