import { Minus, Plus, ShoppingBag } from 'lucide-react';
import {
  useCartStore,
  type CartItem,
  type CartShopMeta,
} from '../model/cartStore';

export interface CartItemActionProps {
  readonly shop: CartShopMeta;
  readonly item: Omit<CartItem, 'qty'>;
  readonly disabled?: boolean;
  readonly onShopConflict?: (existingShopName: string) => void;
  readonly compact?: boolean;
  readonly variant?: 'emerald' | 'dark-icon';
}

/**
 * Shared inline Add / `- qty +` stepper used across Discovery cards and Storefront rows.
 * Mutates cart state in place without opening the CartDrawer.
 */
export function CartItemAction({
  shop,
  item,
  disabled = false,
  onShopConflict,
  compact = false,
  variant = 'emerald',
}: CartItemActionProps) {
  const items = useCartStore((state) => state.items);
  const cartShop = useCartStore((state) => state.shop);
  const addItem = useCartStore((state) => state.addItem);
  const updateQty = useCartStore((state) => state.updateQty);

  const currentItem =
    cartShop?.id === shop.id
      ? items.find((i) => i.listingId === item.listingId)
      : undefined;

  const isService = item.listingType === 'SERVICE';
  const outOfStock = !isService && item.stockQty <= 0;
  const atStockLimit = !isService && currentItem !== undefined && currentItem.qty >= item.stockQty;

  if (currentItem) {
    return (
      <div className="inline-flex items-center overflow-hidden rounded-xl bg-[#144d29] text-white shadow-xs">
        <button
          type="button"
          onClick={() => updateQty(item.listingId, currentItem.qty - 1)}
          aria-label={`Decrease ${item.title}`}
          className={`flex items-center justify-center font-bold transition-colors hover:bg-[#0f3b1f] ${
            compact ? 'h-7 w-7' : 'h-8 w-8'
          }`}
        >
          <Minus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <span
          aria-label={`${item.title} quantity ${currentItem.qty}`}
          className={`text-center text-xs font-extrabold tabular-nums ${compact ? 'min-w-[1.5rem]' : 'min-w-[1.75rem]'}`}
        >
          {currentItem.qty}
        </span>
        <button
          type="button"
          disabled={disabled || atStockLimit}
          onClick={() => {
            const res = addItem(shop, item, 1);
            if (res.status === 'shop_conflict' && onShopConflict) {
              onShopConflict(res.existingShopName);
            }
          }}
          aria-label={`Increase ${item.title}`}
          title={atStockLimit ? `Max stock ${item.stockQty}` : undefined}
          className={`flex items-center justify-center font-bold transition-colors hover:bg-[#0f3b1f] disabled:cursor-not-allowed disabled:opacity-50 ${
            compact ? 'h-7 w-7' : 'h-8 w-8'
          }`}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  if (variant === 'dark-icon') {
    return (
      <button
        type="button"
        disabled={disabled || outOfStock}
        aria-label={`${isService ? 'Book' : 'Add'} ${item.title}`}
        onClick={() => {
          const res = addItem(shop, item, 1);
          if (res.status === 'shop_conflict' && onShopConflict) {
            onShopConflict(res.existingShopName);
          }
        }}
        className="flex h-8 w-10 items-center justify-center rounded-full bg-slate-900 text-white shadow-xs transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
      >
        <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled || outOfStock}
      onClick={() => {
        const res = addItem(shop, item, 1);
        if (res.status === 'shop_conflict' && onShopConflict) {
          onShopConflict(res.existingShopName);
        }
      }}
      className={`inline-flex items-center gap-1 rounded-xl border border-[#144d29]/40 bg-white font-extrabold text-[#144d29] transition-colors hover:border-[#144d29] hover:bg-emerald-50 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 ${
        compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
      }`}
    >
      {isService ? 'BOOK' : 'ADD'}
      <Plus className="h-3 w-3" aria-hidden="true" />
    </button>
  );
}
