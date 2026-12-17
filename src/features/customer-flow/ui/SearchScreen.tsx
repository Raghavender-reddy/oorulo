import { Search } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Town } from '@/entities/town';
import type { ShopConflictPrompt } from '@/features/cart';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import { ProductRowSkeleton } from '@/shared/ui/Skeleton';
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

const TRENDING = ['milk', 'rice', 'tomato', 'onion', 'snacks', 'biryani'];

export function SearchScreen({ town }: { readonly town: Town }) {
  const navigate = useNavigate();
  const store = useStorefront(town);
  const [query, setQuery] = useState('');
  const [conflict, setConflict] = useState<ShopConflictPrompt | null>(null);
  const [requestState, setRequestState] = useState<string | null>(null);

  const normalized = query.trim().toLowerCase();
  const results =
    normalized.length > 0
      ? store.listings.filter((item) =>
          `${item.title} ${item.category} ${item.description ?? ''}`
            .toLowerCase()
            .includes(normalized),
        )
      : [];

  const requestItem = async () => {
    if (normalized.length < 2) {
      return;
    }
    if (!isSupabaseConfigured()) {
      setRequestState(`Requested “${query.trim()}”. We will try to source it.`);
      return;
    }
    const { error } = await getSupabaseClient().rpc('request_item', {
      p_query: query.trim(),
      p_town_id: town.id,
      p_phone: null,
    });
    setRequestState(
      error
        ? error.message
        : `Requested “${query.trim()}”. We will try to source it for ${town.name}.`,
    );
  };

  return (
    <CustomerScreen>
      <ScreenHeader title="Search" subtitle={`${town.name} store`} />

      <div className="space-y-4 px-4 py-3">
        <div className="flex h-12 items-center gap-2 rounded-[14px] border border-line bg-white px-4">
          <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setRequestState(null);
            }}
            placeholder="Search “rice”, “milk”, “biryani”"
            className="w-full bg-transparent text-sm font-semibold text-ink placeholder:text-muted focus:outline-none"
          />
        </div>

        {store.isLoading ? (
          <ProductRowSkeleton label="Loading products…" />
        ) : normalized.length === 0 ? (
          <section className="space-y-2.5">
            <p className="text-[11px] font-extrabold tracking-wider text-muted uppercase">Trending</p>
            <div className="flex flex-wrap gap-2">
              {TRENDING.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => setQuery(term)}
                  className="h-9 rounded-full border border-line bg-white px-3.5 text-[12px] font-extrabold text-ink"
                >
                  {term}
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {!store.isLoading && normalized.length > 0 && results.length > 0 ? (
          <div className="rounded-2xl border border-line bg-white px-3">
            {results.map((item) => (
              <ProductRow
                key={item.id}
                item={item}
                onOpen={() => navigate(`/t/${town.slug}?view=product&id=${item.id}`)}
                onConflict={(name) => setConflict(buildConflictPrompt(item, name))}
              />
            ))}
          </div>
        ) : null}

        {!store.isLoading && normalized.length >= 2 && results.length === 0 ? (
          <EmptyState
            title={`No results for “${query.trim()}”`}
            body="We may still be able to source it. Send a request to the store."
            action={
              requestState ? (
                <p className="rounded-xl bg-tint px-3 py-2 text-xs font-bold text-brand">{requestState}</p>
              ) : (
                <button
                  type="button"
                  onClick={() => void requestItem()}
                  className="h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
                >
                  Request this item
                </button>
              )
            }
          />
        ) : null}
      </div>

      <CartSummaryBar />
      <CartConflictGate prompt={conflict} onClose={() => setConflict(null)} />
    </CustomerScreen>
  );
}
