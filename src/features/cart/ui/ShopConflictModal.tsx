import { X } from 'lucide-react';
import type { CartItem, CartShopMeta } from '../model/cartStore';

export interface ShopConflictPrompt {
  readonly existingShopName: string;
  readonly pendingShop: CartShopMeta;
  readonly pendingItem: Omit<CartItem, 'qty'>;
}

export interface ShopConflictModalProps {
  readonly prompt: ShopConflictPrompt | null;
  readonly onCancel: () => void;
  readonly onReplace: (prompt: ShopConflictPrompt) => void;
}

/**
 * Shared confirmation modal when a buyer adds an item from a different shop
 * while their basket already contains items from another shop.
 */
export function ShopConflictModal({
  prompt,
  onCancel,
  onReplace,
}: ShopConflictModalProps) {
  if (!prompt) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Replace basket confirmation"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-base font-bold text-slate-900">Replace current basket?</h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-600">
          Your basket currently has items from{' '}
          <strong className="text-slate-900">{prompt.existingShopName}</strong>. Orders are
          fulfilled per shop so delivery and pickup stay fast. Clear it and add{' '}
          <strong className="text-slate-900">{prompt.pendingItem.title}</strong> instead?
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Keep existing
          </button>
          <button
            type="button"
            onClick={() => onReplace(prompt)}
            className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            Clear & add item
          </button>
        </div>
      </div>
    </div>
  );
}
