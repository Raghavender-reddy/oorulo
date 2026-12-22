import { ChevronRight, ShoppingBag } from 'lucide-react';
import { computeCartTotals, useCartStore } from '@/features/cart';
import { formatPaiseToInr } from '@/shared/lib/format';

/**
 * Sticky bottom summary bar shown above the primary navigation whenever
 * the buyer has items in their basket and the CartDrawer is closed.
 */
export function StickyBasketBar() {
  const { shop, items, isDrawerOpen, setDrawerOpen } = useCartStore();

  if (!shop || items.length === 0 || isDrawerOpen) {
    return null;
  }

  const totals = computeCartTotals(items, shop);

  return (
    <div className="border-b border-brand/20 bg-cta text-white md:border md:shadow-lg">
      <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6 md:max-w-6xl lg:max-w-7xl lg:px-8">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/15">
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-extrabold tracking-tight">
              {totals.itemCount} {totals.itemCount === 1 ? 'item' : 'items'} •{' '}
              {formatPaiseToInr(totals.subtotalPaise)}
            </p>
            <p className="truncate text-[11px] text-tint">{shop.name}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-white px-3.5 py-2 text-xs font-extrabold text-brand shadow-xs transition-colors hover:bg-tint"
        >
          View Basket
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
