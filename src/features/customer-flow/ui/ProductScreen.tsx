import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Town } from '@/entities/town';
import { useCartStore, type ShopConflictPrompt } from '@/features/cart';
import { formatPaiseToInr } from '@/shared/lib/format';
import { formatPaymentMethodsLabel } from '@/shared/lib/platformConfig';
import { resolveProductImageUrl } from '@/shared/lib/productImages';
import { LoadingRegion, ProductRowSkeleton, Skeleton } from '@/shared/ui/Skeleton';
import { useServiceHours } from '../model/useServiceHours';
import { useStorefront } from '../model/useStorefront';
import {
  AddControl,
  buildConflictPrompt,
  CartConflictGate,
  CustomerScreen,
  PrimaryButton,
  ProductRow,
  ScreenHeader,
  toCartItem,
  toCartShop,
} from './kit';

export function ProductScreen({
  town,
  listingId,
}: {
  readonly town: Town;
  readonly listingId: string;
}) {
  const navigate = useNavigate();
  const store = useStorefront(town);
  const hours = useServiceHours();
  const [conflict, setConflict] = useState<ShopConflictPrompt | null>(null);
  const addItem = useCartStore((state) => state.addItem);
  const cartItems = useCartStore((state) => state.items);
  const cartShop = useCartStore((state) => state.shop);
  const setDrawerOpen = useCartStore((state) => state.setDrawerOpen);

  const item = store.listings.find((row) => row.id === listingId) ?? null;
  const current = item && cartShop?.id === item.shop_id
    ? cartItems.find((row) => row.listingId === item.id)
    : undefined;

  const related = useMemo(() => {
    if (!item) return [];
    return store.listings
      .filter((row) => row.id !== item.id && row.category === item.category)
      .slice(0, 3);
  }, [item, store.listings]);

  if (store.isLoading) {
    return (
      <CustomerScreen>
        <ScreenHeader title="Product" />
        <LoadingRegion label="Loading product…" className="space-y-4 px-4 py-4">
          <Skeleton className="h-64 w-full rounded-3xl" />
          <div className="space-y-2">
            <Skeleton className="h-2.5 w-1/4 rounded-full" />
            <Skeleton className="h-6 w-3/4 rounded-full" />
            <Skeleton className="h-3 w-1/3 rounded-full" />
            <Skeleton className="h-5 w-1/4 rounded-full" />
          </div>
          <Skeleton className="h-12 w-full rounded-xl" />
          <ProductRowSkeleton label="Loading related items…" count={2} withRegion={false} />
        </LoadingRegion>
      </CustomerScreen>
    );
  }

  if (!item) {
    return (
      <CustomerScreen>
        <ScreenHeader title="Product" />
        <div className="p-4">
          <div className="rounded-2xl border border-line bg-white p-6 text-center">
            <h2 className="text-base font-extrabold text-ink">This item is no longer available</h2>
            <p className="mt-1 text-xs text-muted">It may have been removed or gone out of stock.</p>
            <button
              type="button"
              onClick={() => navigate(`/t/${town.slug}`)}
              className="mt-4 h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
            >
              Back to store
            </button>
          </div>
        </div>
      </CustomerScreen>
    );
  }

  const savings = item.mrp_paise && item.mrp_paise > item.price_paise
    ? item.mrp_paise - item.price_paise
    : 0;

  return (
    <CustomerScreen>
      <ScreenHeader title="Product" subtitle={item.shop_name} />

      <div className="space-y-4 px-4 py-4 md:mt-5 md:space-y-8 md:px-0 md:py-0">
        <div className="space-y-4 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-start md:gap-8 md:space-y-0">
          <div className="overflow-hidden rounded-3xl border border-line bg-white md:shadow-2xs">
            <img
              src={resolveProductImageUrl(item.title, item.category, item.image_url)}
              alt={item.title}
              className="h-64 w-full object-cover md:h-[420px]"
            />
          </div>

          <div className="space-y-4 md:rounded-3xl md:border md:border-line md:bg-white md:p-7 md:shadow-2xs">
            <div>
              <p className="text-[11px] font-extrabold tracking-wider text-muted uppercase">{item.category}</p>
              <h1 className="mt-1 text-xl leading-7 font-extrabold text-ink md:text-2xl md:leading-8">{item.title}</h1>
              <p className="mt-0.5 text-xs font-semibold text-muted md:text-sm">{item.unit_label}</p>
              <div className="mt-2 flex flex-wrap items-baseline gap-2 md:mt-3">
                <span className="text-2xl font-extrabold text-ink md:text-3xl">{formatPaiseToInr(item.price_paise)}</span>
                {item.mrp_paise && item.mrp_paise > item.price_paise ? (
                  <span className="text-sm text-muted line-through md:text-base">{formatPaiseToInr(item.mrp_paise)}</span>
                ) : null}
                {savings > 0 ? (
                  <span className="rounded-full bg-gold px-2 py-0.5 text-[10px] font-extrabold text-ink md:px-2.5 md:py-1 md:text-xs">
                    SAVE {formatPaiseToInr(savings)}
                  </span>
                ) : null}
              </div>
              {item.listing_type === 'PRODUCT' && item.stock_qty > 0 && item.stock_qty <= 5 ? (
                <p
                  role="status"
                  className="mt-3 mb-0 rounded-xl border border-warn-ink/30 bg-warn-bg px-3 py-2 text-[13px] font-extrabold text-warn-ink"
                >
                  Hurry, only {item.stock_qty} left in stock
                </p>
              ) : null}
              {item.description ? <p className="mt-2 text-sm leading-6 text-muted md:mt-3">{item.description}</p> : null}
            </div>

            <div className="divide-y divide-line rounded-2xl border border-line bg-white px-4 md:bg-bg/60">
              <InfoLine label="Pack" value={item.unit_label} />
              <InfoLine label="Delivery fee" value={`${formatPaiseToInr(store.deliveryFeePaise)} flat`} />
              <InfoLine label="Pay" value={formatPaymentMethodsLabel(hours.config)} />
            </div>

            <div className="hidden pt-1 md:block">
              {current ? (
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-bg p-2.5">
                  <AddControl item={item} onConflict={(name) => setConflict(buildConflictPrompt(item, name))} />
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(true)}
                    className="h-11 flex-1 rounded-xl bg-brand text-xs font-extrabold text-white transition hover:opacity-95"
                  >
                    View cart
                  </button>
                </div>
              ) : (
                <PrimaryButton
                  disabled={(item.listing_type === 'PRODUCT' && item.stock_qty <= 0) || !hours.open}
                  onClick={() => {
                    const res = addItem(toCartShop(item), toCartItem(item), 1);
                    if (res.status === 'shop_conflict') {
                      setConflict(buildConflictPrompt(item, res.existingShopName));
                    }
                  }}
                >
                  {item.listing_type === 'PRODUCT' && item.stock_qty <= 0
                    ? 'Out of stock'
                    : !hours.open
                      ? `Closed · opens ${hours.opensAtLabel}`
                      : `Add to cart · ${formatPaiseToInr(item.price_paise)}`}
                </PrimaryButton>
              )}
            </div>
          </div>
        </div>

        {related.length > 0 ? (
          <section className="space-y-2 md:space-y-3">
            <h2 className="text-[15px] font-extrabold text-ink md:text-lg">Goes well with</h2>
            <div className="rounded-2xl border border-line bg-white px-3 md:grid md:grid-cols-2 md:gap-3 md:border-0 md:bg-transparent md:px-0 lg:grid-cols-3">
              {related.map((row) => (
                <ProductRow
                  key={row.id}
                  item={row}
                  onOpen={() => navigate(`/t/${town.slug}?view=product&id=${row.id}`)}
                  onConflict={(name) => setConflict(buildConflictPrompt(row, name))}
                />
              ))}
            </div>
          </section>
        ) : null}
      </div>

      <div className="sticky bottom-2 z-30 px-4 pb-2 md:hidden">
        {current ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-white p-2.5 shadow-lg">
            <AddControl item={item} onConflict={(name) => setConflict(buildConflictPrompt(item, name))} />
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="h-11 flex-1 rounded-xl bg-brand text-xs font-extrabold text-white"
            >
              View cart
            </button>
          </div>
        ) : (
          <PrimaryButton
            disabled={(item.listing_type === 'PRODUCT' && item.stock_qty <= 0) || !hours.open}
            onClick={() => {
              const res = addItem(toCartShop(item), toCartItem(item), 1);
              if (res.status === 'shop_conflict') {
                setConflict(buildConflictPrompt(item, res.existingShopName));
              }
            }}
          >
            {item.listing_type === 'PRODUCT' && item.stock_qty <= 0
              ? 'Out of stock'
              : !hours.open
                ? `Closed · opens ${hours.opensAtLabel}`
                : `Add to cart · ${formatPaiseToInr(item.price_paise)}`}
          </PrimaryButton>
        )}
      </div>

      <CartConflictGate prompt={conflict} onClose={() => setConflict(null)} />
    </CustomerScreen>
  );
}

function InfoLine({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3 text-sm">
      <span className="text-muted">{label}</span>
      <span className="font-extrabold text-ink">{value}</span>
    </div>
  );
}
