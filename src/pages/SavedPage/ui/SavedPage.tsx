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
    if (!first) {
      return;
    }

    const shopMeta = {
      id: first.shopId,
      townId: activeTown?.id ?? 'a1000000-0000-4000-8000-000000000004',
      name: first.shopName,
      slug: first.shopSlug,
      minOrderPaise: 0,
      deliveryFeePaise: activeTown?.default_delivery_fee_paise ?? 2000,
      freeDeliveryAbovePaise: activeTown?.free_delivery_above_paise ?? 0,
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
      <div className="flex items-center justify-between border-b border-line pb-3">
        <div>
          <h1 className="text-xl font-extrabold text-ink">Favourite</h1>
          <p className="text-xs text-muted">
            Quick reorder list &amp; order history
          </p>
        </div>
        <Link
          to="/orders"
          className="inline-flex items-center gap-1.5 rounded-full bg-cta/12 px-3.5 py-2 text-xs font-bold text-brand hover:bg-cta/20"
        >
          <Package className="h-3.5 w-3.5" aria-hidden="true" />
          My Orders
        </Link>
      </div>

      {savedItems.length === 0 ? (
        <div className="rounded-3xl border border-line bg-white p-8 text-center shadow-xs">
          <Heart className="mx-auto h-10 w-10 text-muted/60" aria-hidden="true" />
          <h2 className="mt-3 text-base font-bold text-ink">No favourites yet</h2>
          <p className="mt-1 text-xs text-muted">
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
          <div className="divide-y divide-line overflow-hidden rounded-3xl border border-line bg-white shadow-2xs md:grid md:grid-cols-2 md:gap-3 md:divide-y-0 md:overflow-visible md:rounded-none md:border-0 md:bg-transparent md:shadow-none">
            {savedItems.map((item) => (
              <div key={item.listingId} className="flex items-center gap-3.5 p-4 md:rounded-2xl md:border md:border-line md:bg-white md:shadow-2xs">
                <img
                  src={item.imageUrl}
                  alt={item.title}
                  className="h-14 w-14 shrink-0 rounded-xl border border-line object-cover"
                />

                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-sm font-bold text-ink">{item.title}</h3>
                  <p className="text-xs text-muted">
                    {item.unitLabel} • {item.shopName}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-sm font-extrabold text-ink">
                    {formatPaiseToInr(item.pricePaise)}
                  </span>
                  <Link
                    to={`/t/${item.townSlug}/shop/${item.shopSlug}`}
                    aria-label={`Open ${item.shopName}`}
                    className="rounded-lg p-1 text-muted/60 hover:bg-tint hover:text-ink"
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => toggleSavedItem(item)}
                    aria-label={`Remove ${item.title} from favourites`}
                    className="rounded-lg p-1 text-muted/60 hover:bg-error-bg hover:text-error"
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
            className="w-full md:w-auto md:px-8"
          >
            <ShoppingCart className="h-4 w-4" aria-hidden="true" />
            Add All To Cart
          </KitPrimaryButton>
        </>
      )}
    </div>
  );
}
