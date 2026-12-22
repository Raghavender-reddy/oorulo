import { Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { Town } from '@/entities/town';
import { useAuth } from '@/features/auth';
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
  const [searchParams] = useSearchParams();
  const { user, openAuthModal } = useAuth();
  const store = useStorefront(town);
  const initialQ = searchParams.get('q') ?? '';
  const [query, setQuery] = useState(initialQ);
  const [conflict, setConflict] = useState<ShopConflictPrompt | null>(null);
  const [requestState, setRequestState] = useState<string | null>(null);

  useEffect(() => {
    const paramQ = searchParams.get('q') ?? '';
    if (paramQ) {
      setQuery(paramQ);
    }
  }, [searchParams]);

  const trendingTerms = useMemo(() => {
    const inStock = store.listings.filter(
      (item) => item.listing_type === 'SERVICE' || item.stock_qty > 0,
    );
    if (inStock.length === 0) return TRENDING;
    const terms: string[] = [];
    const seen = new Set<string>();
    for (const item of inStock) {
      const label = item.title.split('(')[0]?.trim();
      if (label && !seen.has(label.toLowerCase())) {
        seen.add(label.toLowerCase());
        terms.push(label);
      }
      if (terms.length >= 6) break;
    }
    return terms.length > 0 ? terms : TRENDING;
  }, [store.listings]);

  const [rankedIds, setRankedIds] = useState<readonly string[]>([]);

  const normalized = query.trim().toLowerCase();

  // Catalogue search from migration 011 (fuzzy match, keywords, barcode, SKU). It ranks the
  // results; anything the server does not know still matches by name on this device.
  useEffect(() => {
    if (normalized.length < 2 || !isSupabaseConfigured()) {
      setRankedIds([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void getSupabaseClient()
        .rpc('search_products', {
          p_town_id: town.id,
          p_query: query.trim(),
          p_category_id: null,
          p_limit: 30,
        })
        .then(({ data, error }) => {
          if (!active || error || !Array.isArray(data)) {
            return;
          }
          const ids = (data as { listing_id?: string | null }[])
            .map((row) => row.listing_id)
            .filter((id): id is string => typeof id === 'string');
          setRankedIds(ids);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [normalized, query, town.id]);

  const localMatches =
    normalized.length > 0
      ? store.listings.filter((item) =>
          `${item.title} ${item.category} ${item.description ?? ''}`
            .toLowerCase()
            .includes(normalized),
        )
      : [];
  const byId = new Map(store.listings.map((item) => [item.id, item]));
  const ranked = rankedIds
    .map((id) => byId.get(id))
    .filter((item): item is (typeof store.listings)[number] => item !== undefined);
  const rankedSet = new Set(ranked.map((item) => item.id));
  const results = normalized.length > 0
    ? [...ranked, ...localMatches.filter((item) => !rankedSet.has(item.id))]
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

      <div className="space-y-4 px-4 py-3 md:space-y-6 md:px-0 md:py-5">
        <div className="flex h-12 items-center gap-2 rounded-[14px] border border-line bg-white px-4 md:h-13 md:max-w-2xl md:shadow-2xs">
          <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setRequestState(null);
            }}
            placeholder="Search “rice”, “milk”, “biryani”"
            className="w-full bg-transparent text-sm font-semibold text-ink placeholder:text-muted focus:outline-none"
          />
          {query.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setRequestState(null);
              }}
              aria-label="Clear search"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-tint text-ink hover:bg-line"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {store.isLoading ? (
          <ProductRowSkeleton label="Loading products…" />
        ) : normalized.length === 0 ? (
          <section className="space-y-2.5">
            <p className="text-[11px] font-extrabold tracking-wider text-muted uppercase">Trending</p>
            <div className="flex flex-wrap gap-2">
              {trendingTerms.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => setQuery(term)}
                  className="h-9 rounded-full border border-line bg-white px-3.5 text-[12px] font-extrabold text-ink transition hover:border-brand hover:bg-tint"
                >
                  {term}
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {!store.isLoading && normalized.length > 0 && results.length > 0 ? (
          <div className="rounded-2xl border border-line bg-white px-3 md:grid md:grid-cols-2 md:gap-3 md:border-0 md:bg-transparent md:px-0 lg:grid-cols-3">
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
              ) : !user && isSupabaseConfigured() ? (
                <button
                  type="button"
                  onClick={() => openAuthModal('signin')}
                  className="h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
                >
                  Sign in to request an item
                </button>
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
