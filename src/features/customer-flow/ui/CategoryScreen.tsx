import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Town } from '@/entities/town';
import type { ShopConflictPrompt } from '@/features/cart';
import { ProductRowSkeleton } from '@/shared/ui/Skeleton';
import { ALL_CATEGORY_IMAGE, matchesStorefrontCategory } from '../model/storefrontCategories';
import { useStorefrontCategories } from '../model/useStorefrontCategories';
import { useStorefront } from '../model/useStorefront';
import {
  buildConflictPrompt,
  CartConflictGate,
  CartSummaryBar,
  CustomerScreen,
  EmptyState,
  ProductTile,
  ScreenHeader,
} from './kit';

export function CategoryScreen({
  town,
  categoryId,
}: {
  readonly town: Town;
  readonly categoryId: string;
}) {
  const navigate = useNavigate();
  const store = useStorefront(town);
  const categories = useStorefrontCategories();
  const [conflict, setConflict] = useState<ShopConflictPrompt | null>(null);

  const active =
    categoryId === 'all'
      ? null
      : categories.find((row) => row.id === categoryId) ?? null;
  const title = active?.label ?? 'All grocery';

  const items = useMemo(
    () => store.grocery.filter((item) => matchesStorefrontCategory(item, categoryId, categories)),
    [store.grocery, categoryId, categories],
  );

  const base = `/t/${town.slug}`;

  return (
    <CustomerScreen>
      <ScreenHeader title={title} subtitle="Fresh today" />

      <div className={categories.length > 0 ? 'grid grid-cols-[84px_1fr] md:mt-5 md:grid-cols-[230px_1fr] md:gap-6' : 'block md:mt-5'}>
        {categories.length > 0 ? (
        <nav
          aria-label="Categories"
          className="no-scrollbar sticky top-0 h-[calc(100dvh-4.5rem)] self-start overflow-y-auto border-r border-line bg-white pb-28 md:top-20 md:h-[calc(100dvh-6.5rem)] md:rounded-2xl md:border md:p-2 md:pb-2 md:shadow-2xs"
        >
          {[{ id: 'all', label: 'All', imageUrl: ALL_CATEGORY_IMAGE }, ...categories].map(
            (cat) => {
              const selected = cat.id === categoryId || (cat.id === 'all' && !active);
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-current={selected ? 'true' : undefined}
                  onClick={() => navigate(`${base}?view=category&cat=${cat.id}`, { replace: true })}
                  className={`relative flex w-full flex-col items-center gap-1 px-1.5 py-2.5 text-center transition md:flex-row md:gap-3 md:rounded-xl md:px-3 md:py-2.5 md:text-left ${
                    selected ? 'bg-tint' : 'bg-white hover:bg-bg'
                  }`}
                >
                  {selected ? (
                    <span className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-brand md:inset-y-2.5" aria-hidden="true" />
                  ) : null}
                  {cat.imageUrl ? (
                    <img
                      src={cat.imageUrl}
                      alt=""
                      loading="lazy"
                      className="h-10 w-10 shrink-0 rounded-full border border-line bg-white object-cover md:h-10 md:w-10"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-tint text-sm font-extrabold text-brand"
                    >
                      {cat.label.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span
                    className={`text-[11px] leading-3.5 md:text-xs ${
                      selected ? 'font-extrabold text-brand' : 'font-bold text-ink'
                    }`}
                  >
                    {cat.label}
                  </span>
                </button>
              );
            },
          )}
        </nav>
        ) : null}

        <div className="min-w-0 p-3 md:p-0">
          <p className="m-0 mb-2 text-[12px] font-extrabold text-muted md:mb-3 md:text-sm">
            {store.isLoading ? 'Loading…' : `${items.length} ${items.length === 1 ? 'item' : 'items'}`}
          </p>
          {store.isLoading ? (
            <ProductRowSkeleton label="Loading items…" count={4} />
          ) : items.length > 0 ? (
            <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:gap-5 lg:grid-cols-4">
              {items.map((item) => (
                <ProductTile
                  key={item.id}
                  item={item}
                  onOpen={() => navigate(`${base}?view=product&id=${item.id}`)}
                  onConflict={(name) => setConflict(buildConflictPrompt(item, name))}
                />
              ))}
            </div>
          ) : (
            <EmptyState
              title="Nothing here yet"
              body={`No items in ${title.toLowerCase()} right now. Please check another category.`}
              action={
                <button
                  type="button"
                  onClick={() => navigate(`${base}?view=category&cat=all`, { replace: true })}
                  className="h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
                >
                  See all groceries
                </button>
              }
            />
          )}
        </div>
      </div>

      <CartSummaryBar />
      <CartConflictGate prompt={conflict} onClose={() => setConflict(null)} />
    </CustomerScreen>
  );
}
