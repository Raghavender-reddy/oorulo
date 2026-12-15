import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Town } from '@/entities/town';
import type { ShopConflictPrompt } from '@/features/cart';
import {
  matchesStorefrontCategory,
  STOREFRONT_CATEGORIES,
} from '../model/storefrontCategories';
import { useStorefront } from '../model/useStorefront';
import {
  buildConflictPrompt,
  CartConflictGate,
  CartSummaryBar,
  CustomerScreen,
  EmptyState,
  ProductRow,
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
  const [conflict, setConflict] = useState<ShopConflictPrompt | null>(null);

  const active =
    categoryId === 'all'
      ? null
      : STOREFRONT_CATEGORIES.find((row) => row.id === categoryId) ?? null;
  const title = active?.label ?? 'All grocery';

  const items = useMemo(
    () => store.grocery.filter((item) => matchesStorefrontCategory(item, categoryId)),
    [store.grocery, categoryId],
  );

  const base = `/t/${town.slug}`;

  return (
    <CustomerScreen>
      <ScreenHeader title={title} subtitle="Fresh today" />

      <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 py-3">
        <button
          type="button"
          onClick={() => navigate(`${base}?view=category&cat=all`)}
          className={`h-9 shrink-0 rounded-full border px-3.5 text-[12px] font-extrabold ${
            categoryId === 'all'
              ? 'border-brand bg-brand text-white'
              : 'border-line bg-white text-ink'
          }`}
        >
          All
        </button>
        {STOREFRONT_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => navigate(`${base}?view=category&cat=${cat.id}`)}
            className={`h-9 shrink-0 rounded-full border px-3.5 text-[12px] font-extrabold ${
              cat.id === categoryId
                ? 'border-brand bg-brand text-white'
                : 'border-line bg-white text-ink'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="px-4">
        {store.isLoading ? (
          <div className="space-y-2">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-20 animate-pulse rounded-2xl bg-white" />
            ))}
          </div>
        ) : items.length > 0 ? (
          <div className="rounded-2xl border border-line bg-white px-3">
            {items.map((item) => (
              <ProductRow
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
                onClick={() => navigate(`${base}?view=category&cat=all`)}
                className="h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
              >
                See all groceries
              </button>
            }
          />
        )}
      </div>

      <CartSummaryBar />
      <CartConflictGate prompt={conflict} onClose={() => setConflict(null)} />
    </CustomerScreen>
  );
}
