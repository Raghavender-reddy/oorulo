import { ChevronRight, Heart, Package, ShoppingCart, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useCartStore, useSavedItemsStore } from '@/features/cart';
import { useTownContext } from '@/features/town-discovery';
import { formatPaiseToInr } from '@/shared/lib/format';
import { KitPrimaryButton } from '@/shared/ui/uiKit';

export function SavedPage() {
  const { savedItems, toggleSavedItem } = useSavedItemsStore();
  const { addItem, setDrawerOpen } = useCartStore();
  const { activeTown } = useTownContext();

  const handleAddAllToCart = () => {
    const first = savedItems[0];
    if (!first || !activeTown) {
      return;
    }

    const shopMeta = {
      id: first.shopId,
      townId: activeTown.id,
      name: first.shopName,
      slug: first.shopSlug,
      minOrderPaise: 0,
      deliveryFeePaise: activeTown.default_delivery_fee_paise,
      freeDeliveryAbovePaise: activeTown.free_delivery_above_paise,
      phoneWhatsapp: '',
      upiId: null,
    };

    for (const item of savedItems) {
      if (item.shopId !== first.shopId) {
        continue;
      }
      addItem(
        shopMeta,
        {
          listingId: item.listingId,
          title: item.title,
          listingType: item.listingType,
          pricePaise: item.pricePaise,
          unitLabel: item.unitLabel,
          stockQty: 10,
          imageUrl: item.imageUrl,
        },
        1,
      );
    }
    setDrawerOpen(true);
  };

  return (
    <div className="space-y-5 pb-8">
      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
        <div>
          <h1 className="text-xl font-extrabold text-[#181725]">Favourite</h1>
          <p className="text-xs text-[#7C7C7C]">
            Quick reorder list &amp; order history
          </p>
        </div>
        <Link
          to="/orders"
          className="inline-flex items-center gap-1.5 rounded-full bg-[#53B175]/12 px-3.5 py-2 text-xs font-bold text-[#3f915d] hover:bg-[#53B175]/20"
        >
          <Package className="h-3.5 w-3.5" aria-hidden="true" />
          My Orders
        </Link>
      </div>

      {savedItems.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xs">
          <Heart className="mx-auto h-10 w-10 text-slate-300" aria-hidden="true" />
          <h2 className="mt-3 text-base font-bold text-[#181725]">No favourites yet</h2>
          <p className="mt-1 text-xs text-[#7C7C7C]">
            Tap the heart icon on any product details sheet to save it here.
          </p>
          <Link to="/">
            <KitPrimaryButton type="button" className="mt-5 px-6">
              Explore Groceries
            </KitPrimaryButton>
          </Link>
        </div>
      ) : (
        <>
          <div className="divide-y divide-slate-200 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xs">
            {savedItems.map((item) => (
              <div key={item.listingId} className="flex items-center gap-3.5 p-4">
                <img
                  src={item.imageUrl}
                  alt={item.title}
                  className="h-14 w-14 shrink-0 rounded-xl border border-slate-100 object-cover"
                />

                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-sm font-bold text-[#181725]">{item.title}</h3>
                  <p className="text-xs text-[#7C7C7C]">
                    {item.unitLabel} • {item.shopName}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-sm font-extrabold text-[#181725]">
                    {formatPaiseToInr(item.pricePaise)}
                  </span>
                  <Link
                    to={`/t/${item.townSlug}/shop/${item.shopSlug}`}
                    aria-label={`Open ${item.shopName}`}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => toggleSavedItem(item)}
                    aria-label={`Remove ${item.title} from favourites`}
                    className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <KitPrimaryButton
            type="button"
            onClick={handleAddAllToCart}
            className="w-full"
          >
            <ShoppingCart className="h-4 w-4" aria-hidden="true" />
            Add All To Cart
          </KitPrimaryButton>
        </>
      )}
    </div>
  );
}
