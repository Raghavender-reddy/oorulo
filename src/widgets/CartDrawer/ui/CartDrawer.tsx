import { Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { computeCartTotals, useCartStore } from '@/features/cart';
import { CheckoutModal } from '@/features/checkout';
import { formatPaiseToInr } from '@/shared/lib/format';

export function CartDrawer() {
  const { shop, items, isDrawerOpen, setDrawerOpen, updateQty, removeItem, clearCart } =
    useCartStore();
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  const totals = computeCartTotals(items, shop);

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
                  {items.map((item) => (
                    <div
                      key={item.listingId}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                          {item.listingType}
                        </span>
                        <p className="mt-1 truncate text-sm font-semibold text-slate-900">
                          {item.title}
                        </p>
                        <p className="text-xs text-slate-500">
                          {formatPaiseToInr(item.pricePaise)} / {item.unitLabel}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateQty(item.listingId, item.qty - 1)}
                          aria-label={`Decrease ${item.title}`}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-6 text-center text-xs font-bold text-slate-900">
                          {item.qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQty(item.listingId, item.qty + 1)}
                          aria-label={`Increase ${item.title}`}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeItem(item.listingId)}
                          aria-label={`Remove ${item.title}`}
                          className="ml-1 rounded-lg p-1.5 text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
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

                <button
                  type="button"
                  disabled={!totals.minOrderMet}
                  onClick={() => {
                    setDrawerOpen(false);
                    setCheckoutOpen(true);
                  }}
                  className="mt-3 w-full rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                >
                  {totals.hasServiceItem ? 'Proceed to Book Service' : 'Proceed to Checkout'}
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
