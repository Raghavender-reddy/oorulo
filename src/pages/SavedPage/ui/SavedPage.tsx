import { Heart, Package, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useSavedItemsStore } from '@/features/cart';
import { formatPaiseToInr } from '@/shared/lib/format';

export function SavedPage() {
  const { savedItems, toggleSavedItem } = useSavedItemsStore();

  return (
    <div className="space-y-5 pb-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Saved Items</h1>
          <p className="text-xs text-slate-500">
            Your favourite local groceries &amp; quick links
          </p>
        </div>
        <Link
          to="/orders"
          className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
        >
          <Package className="h-3.5 w-3.5" aria-hidden="true" />
          My Orders
        </Link>
      </div>

      {savedItems.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xs">
          <Heart className="mx-auto h-10 w-10 text-slate-300" aria-hidden="true" />
          <h2 className="mt-3 text-base font-bold text-slate-900">No saved items yet</h2>
          <p className="mt-1 text-xs text-slate-500">
            Tap the heart icon on any product details sheet to save it for quick repeat shopping.
          </p>
          <Link
            to="/"
            className="mt-4 inline-block rounded-full bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
          >
            Browse Groceries
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {savedItems.map((item) => (
            <div
              key={item.listingId}
              className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-3 shadow-xs"
            >
              <div>
                <img
                  src={item.imageUrl}
                  alt={item.title}
                  className="h-28 w-full rounded-2xl object-cover"
                />
                <h3 className="mt-2 line-clamp-2 text-xs font-extrabold text-slate-900">
                  {item.title}
                </h3>
                <Link
                  to={`/t/${item.townSlug}/shop/${item.shopSlug}`}
                  className="mt-0.5 block truncate text-[10px] font-semibold text-emerald-700 hover:underline"
                >
                  {item.shopName}
                </Link>
              </div>

              <div className="mt-3 flex items-center justify-between pt-1">
                <div>
                  <span className="text-sm font-black text-slate-900">
                    {formatPaiseToInr(item.pricePaise)}
                  </span>
                  <span className="block text-[10px] text-slate-500">{item.unitLabel}</span>
                </div>
                <button
                  type="button"
                  onClick={() => toggleSavedItem(item)}
                  aria-label={`Remove ${item.title} from saved`}
                  className="rounded-full bg-rose-50 p-2 text-rose-600 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
