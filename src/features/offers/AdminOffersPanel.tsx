import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { storageProvider } from '@/shared/config/container';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { confirmDialog } from '@/shared/ui/ConfirmDialog';
import { BroadcastAlertCard } from './BroadcastAlertCard';
import { conflictTitle, offerSummary, type OfferKind } from './offerMath';

interface OfferRow {
  readonly id: string;
  readonly kind: OfferKind;
  readonly title: string;
  readonly value: number;
  readonly min_cart_paise: number;
  readonly image_url: string | null;
  readonly link_url: string | null;
  readonly starts_at: string;
  readonly ends_at: string | null;
  readonly status: 'LIVE' | 'PAUSED';
  readonly offer_targets: ReadonlyArray<{ listing_id: string | null; category_id: string | null }>;
}

const KIND_LABEL: Record<OfferKind, string> = {
  PERCENT_OFF: 'Percent off a product or category',
  AMOUNT_OFF: 'Amount off a product or category',
  CART_PERCENT: 'Percent off the whole cart',
  CART_AMOUNT: 'Amount off the whole cart',
  BANNER: 'Banner only (picture on home)',
};

function describeError(e: unknown): string {
  if (e && typeof e === 'object') {
    const o = e as { message?: string; code?: string; details?: string; hint?: string };
    return [o.message, o.code ? `(code ${o.code})` : '', o.details, o.hint].filter(Boolean).join(' ') || 'unknown error';
  }
  return typeof e === 'string' ? e : 'unknown error';
}

const isItemKind = (k: OfferKind) => k === 'PERCENT_OFF' || k === 'AMOUNT_OFF';
const isCartKind = (k: OfferKind) => k === 'CART_PERCENT' || k === 'CART_AMOUNT';
const isPercentKind = (k: OfferKind) => k === 'PERCENT_OFF' || k === 'CART_PERCENT';

function state(o: OfferRow, now: number): 'Live' | 'Paused' | 'Scheduled' | 'Ended' {
  if (o.status === 'PAUSED') return 'Paused';
  if (new Date(o.starts_at).getTime() > now) return 'Scheduled';
  if (o.ends_at && new Date(o.ends_at).getTime() <= now) return 'Ended';
  return 'Live';
}

/** Admin: create, pause and delete offers. The server blocks clashes and applies discounts. */
export function AdminOffersPanel({ townId }: { readonly townId: string | null }) {
  const client = getSupabaseClient();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<OfferKind>('PERCENT_OFF');
  const [title, setTitle] = useState('');
  const [value, setValue] = useState('');
  const [minCart, setMinCart] = useState('');
  const [image, setImage] = useState('');
  const [uploading, setUploading] = useState(false);
  const [link, setLink] = useState('');
  const [starts, setStarts] = useState('');
  const [ends, setEnds] = useState('');
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [listingIds, setListingIds] = useState<string[]>([]);
  const [find, setFind] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [clash, setClash] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const offersQuery = useQuery({
    queryKey: ['admin-offers'],
    queryFn: async () => {
      const full = await client
        .from('offers')
        .select('id, kind, title, value, min_cart_paise, image_url, link_url, starts_at, ends_at, status, offer_targets(listing_id, category_id)')
        .order('created_at', { ascending: false });
      if (!full.error) return (full.data ?? []) as unknown as OfferRow[];
      const plain = await client
        .from('offers')
        .select('id, kind, title, value, min_cart_paise, image_url, link_url, starts_at, ends_at, status')
        .order('created_at', { ascending: false });
      if (plain.error) throw plain.error;
      return ((plain.data ?? []) as unknown as OfferRow[]).map((o) => ({ ...o, offer_targets: [] }));
    },
  });
  const categoriesQuery = useQuery({
    queryKey: ['admin-offers', 'categories'],
    queryFn: async () => {
      const { data } = await client.from('categories').select('id, name, slug').eq('is_active', true).order('sort_order');
      return (data ?? []) as Array<{ id: string; name: string; slug: string }>;
    },
  });
  const restaurantsQuery = useQuery({
    queryKey: ['admin-offers', 'restaurants', townId],
    enabled: Boolean(townId),
    queryFn: async () => {
      const { data } = await client
        .from('shops')
        .select('name, slug')
        .eq('town_id', townId as string)
        .eq('is_hub', false)
        .is('deleted_at', null)
        .or('category.ilike.%restaurant%,category.ilike.%food%,category.ilike.%kitchen%')
        .order('name', { ascending: true });
      return (data ?? []) as Array<{ name: string; slug: string | null }>;
    },
  });
  const pageLinks: ReadonlyArray<{ value: string; label: string }> = [
    { value: '?view=category&cat=all', label: 'All groceries' },
    { value: '?view=food', label: 'Food' },
    { value: '/cart', label: 'Cart' },
    { value: '/orders', label: 'My orders' },
    { value: '/profile', label: 'Profile' },
  ];
  const knownLinks = new Set<string>([
    '',
    ...pageLinks.map((p) => p.value),
    ...(categoriesQuery.data ?? []).map((c) => `?view=category&cat=${c.slug}`),
    ...(restaurantsQuery.data ?? []).flatMap((r) => (r.slug ? [`/restaurant/${r.slug}`] : [])),
  ]);
  const linkIsCustom = link !== '' && !knownLinks.has(link);
  const [customLink, setCustomLink] = useState(false);
  const showCustom = customLink || linkIsCustom;
  const listingsQuery = useQuery({
    queryKey: ['admin-offers', 'listings'],
    queryFn: async () => {
      const { data } = await client
        .from('listings')
        .select('id, title')
        .is('deleted_at', null)
        .order('title')
        .limit(500);
      return (data ?? []) as Array<{ id: string; title: string }>;
    },
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-offers'] });
    void queryClient.invalidateQueries({ queryKey: ['live-offers'] });
  };

  const save = async (args: {
    id: string | null;
    kind: OfferKind;
    title: string;
    value: number;
    minCartPaise: number;
    image: string;
    link: string;
    starts: string | null;
    ends: string | null;
    status: 'LIVE' | 'PAUSED';
    listingIds: string[];
    categoryIds: string[];
  }) => {
    const { error } = await client.rpc('save_offer', {
      p_offer_id: args.id,
      p_kind: args.kind,
      p_title: args.title,
      p_value: args.value,
      p_min_cart_paise: args.minCartPaise,
      p_image_url: args.image,
      p_link_url: args.link,
      p_starts: args.starts,
      p_ends: args.ends,
      p_status: args.status,
      p_town_id: townId,
      p_listing_ids: args.listingIds,
      p_category_ids: args.categoryIds,
    });
    if (error) {
      const other = conflictTitle(error.code, error.message);
      if (other) {
        setClash(`This offer clashes with "${other}". Pause that one or change the dates.`);
        setMessage(null);
      } else {
        setClash(null);
        setMessage(error.code === '42501' ? 'You do not have permission to change offers.' : error.message);
      }
      return false;
    }
    setClash(null);
    refresh();
    return true;
  };

  const create = async (e: FormEvent, status: 'LIVE' | 'PAUSED' = 'LIVE') => {
    e.preventDefault();
    setMessage(null);
    const num = Number(value);
    if (kind !== 'BANNER' && (!Number.isFinite(num) || num <= 0)) {
      setMessage('Enter a value above zero.');
      return;
    }
    if (kind === 'BANNER' && !image.trim()) {
      setMessage('A banner needs a picture link.');
      return;
    }
    if (isItemKind(kind) && listingIds.length + categoryIds.length === 0) {
      setMessage('Pick at least one product or category.');
      return;
    }
    const startIso = starts ? new Date(starts).toISOString() : null;
    const endIso = ends ? new Date(ends).toISOString() : null;
    if (startIso && endIso && endIso <= startIso) {
      setMessage('The end must be after the start.');
      return;
    }
    const ok = await save({
      id: editingId,
      kind,
      title: title.trim(),
      value: kind === 'BANNER' ? 0 : isPercentKind(kind) ? Math.round(num) : Math.round(num * 100),
      minCartPaise: isCartKind(kind) ? Math.round(Number(minCart || '0') * 100) : 0,
      image: image.trim(),
      link: link.trim(),
      starts: startIso,
      ends: endIso,
      status,
      listingIds: isItemKind(kind) ? listingIds : [],
      categoryIds: isItemKind(kind) ? categoryIds : [],
    });
    if (ok) {
      setMessage(status === 'LIVE' ? 'Offer is live. Customers see it now.' : 'Saved as a draft. It is paused.');
      setEditingId(null);
      setTitle('');
      setValue('');
      setMinCart('');
      setImage('');
      setLink('');
      setCustomLink(false);
      setStarts('');
      setEnds('');
      setListingIds([]);
      setCategoryIds([]);
    }
  };

  const toggle = async (o: OfferRow) => {
    const next = o.status === 'LIVE' ? 'PAUSED' : 'LIVE';
    const ok = await save({
      id: o.id,
      kind: o.kind,
      title: o.title,
      value: o.value,
      minCartPaise: o.min_cart_paise,
      image: o.image_url ?? '',
      link: o.link_url ?? '',
      starts: o.starts_at,
      ends: o.ends_at,
      status: next,
      listingIds: o.offer_targets.map((t) => t.listing_id).filter((x): x is string => !!x),
      categoryIds: o.offer_targets.map((t) => t.category_id).filter((x): x is string => !!x),
    });
    if (ok) setMessage(next === 'LIVE' ? 'Offer is live.' : 'Offer paused.');
  };

  const toLocalInput = (iso: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const edit = (o: OfferRow) => {
    setEditingId(o.id);
    setKind(o.kind);
    setTitle(o.title);
    setValue(o.kind === 'BANNER' ? '' : isPercentKind(o.kind) ? String(o.value) : String(o.value / 100));
    setMinCart(o.min_cart_paise ? String(o.min_cart_paise / 100) : '');
    setImage(o.image_url ?? '');
    setLink(o.link_url ?? '');
    setStarts(toLocalInput(o.starts_at));
    setEnds(toLocalInput(o.ends_at));
    setListingIds(o.offer_targets.map((t) => t.listing_id).filter((x): x is string => !!x));
    setCategoryIds(o.offer_targets.map((t) => t.category_id).filter((x): x is string => !!x));
    setMessage(`Editing "${o.title}". Change it and save.`);
    setClash(null);
  };

  const uploadBannerImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    const res = await storageProvider.uploadCompressedImage(file, 'banners');
    setUploading(false);
    if (!res.ok) {
      setMessage(res.error.message);
      return;
    }
    setImage(res.value.publicUrl);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setTitle('');
    setValue('');
    setMinCart('');
    setImage('');
    setLink('');
    setCustomLink(false);
    setStarts('');
    setEnds('');
    setListingIds([]);
    setCategoryIds([]);
    setMessage(null);
  };

  const remove = async (o: OfferRow) => {
    const ok = await confirmDialog({
      title: `Delete "${o.title}"?`,
      message: 'Past orders keep the discount they were charged.',
      danger: true,
    });
    if (!ok) return;
    const { error } = await client.rpc('delete_offer', { p_offer_id: o.id });
    if (error) {
      setMessage(error.message);
      return;
    }
    setMessage('Offer deleted.');
    refresh();
  };

  const now = Date.now();
  const offers = offersQuery.data ?? [];
  const matches = (listingsQuery.data ?? [])
    .filter((l) => !find.trim() || l.title.toLowerCase().includes(find.trim().toLowerCase()))
    .slice(0, 20);
  const toggleId = (list: string[], set: (v: string[]) => void, id: string) =>
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  return (
    <section aria-label="Offers" className="space-y-3 text-xs">
      <BroadcastAlertCard />
      {message ? (
        <p role="status" className="m-0 rounded-xl border border-success/40 bg-success-bg px-3 py-2 font-bold text-success">{message}</p>
      ) : null}
      {clash ? (
        <p role="alert" className="m-0 rounded-xl border border-error/40 bg-error-bg px-3 py-2 font-bold text-error">{clash}</p>
      ) : null}

      {offersQuery.error ? (
        <p role="alert" className="m-0 rounded-xl border border-error/40 bg-error-bg px-3 py-2 font-bold text-error">
          Could not load offers: {describeError(offersQuery.error)}
        </p>
      ) : null}

      <form onSubmit={(e) => void create(e)} className="space-y-2 rounded-2xl border border-line bg-white p-4">
        <h2 className="m-0 text-sm font-extrabold text-ink">{editingId ? 'Edit offer' : 'New offer'}</h2>
        <select
          aria-label="Offer type"
          value={kind}
          onChange={(e) => setKind(e.target.value as OfferKind)}
          className="w-full rounded-xl border border-line px-3 py-2"
        >
          {(Object.keys(KIND_LABEL) as OfferKind[]).map((k) => (
            <option key={k} value={k}>{KIND_LABEL[k]}</option>
          ))}
        </select>
        <input
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Offer name"
          aria-label="Offer name"
          className="w-full rounded-xl border border-line px-3 py-2"
        />
        {kind !== 'BANNER' ? (
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            inputMode="decimal"
            placeholder={isPercentKind(kind) ? 'Percent off (1 to 90)' : 'Amount off in Rs'}
            aria-label="Offer value"
            className="w-full rounded-xl border border-line px-3 py-2"
          />
        ) : (
          <>
            <p className="m-0 text-[11px] text-muted">Best size: 1200 x 600 px (2 : 1). Keep the important text in the middle.</p>
            {image ? <img src={image} alt="" className="h-24 w-full rounded-xl border border-line object-cover" /> : null}
            <label className="flex cursor-pointer items-center justify-center rounded-xl bg-tint px-3 py-2 font-bold text-brand">
              {uploading ? 'Uploading…' : image ? 'Replace picture' : 'Upload picture'}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void uploadBannerImage(e)} />
            </label>
            <input value={image} onChange={(e) => setImage(e.target.value)} placeholder="Or paste a picture link" aria-label="Banner picture link" className="w-full rounded-xl border border-line px-3 py-2" />
            <label className="block text-xs font-semibold text-muted">When tapped, open</label>
            <select
              value={showCustom ? '__custom' : link}
              onChange={(e) => {
                if (e.target.value === '__custom') {
                  setCustomLink(true);
                } else {
                  setCustomLink(false);
                  setLink(e.target.value);
                }
              }}
              aria-label="Banner destination"
              className="w-full rounded-xl border border-line bg-white px-3 py-2"
            >
              <option value="">Nothing (just a picture)</option>
              <optgroup label="Pages">
                {pageLinks.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </optgroup>
              {(categoriesQuery.data ?? []).length > 0 ? (
                <optgroup label="Grocery categories">
                  {(categoriesQuery.data ?? []).map((c) => (
                    <option key={c.id} value={`?view=category&cat=${c.slug}`}>{c.name}</option>
                  ))}
                </optgroup>
              ) : null}
              {(restaurantsQuery.data ?? []).some((r) => r.slug) ? (
                <optgroup label="Restaurants">
                  {(restaurantsQuery.data ?? []).flatMap((r) =>
                    r.slug ? [<option key={r.slug} value={`/restaurant/${r.slug}`}>{r.name}</option>] : [],
                  )}
                </optgroup>
              ) : null}
              <option value="__custom">Other link...</option>
            </select>
            {showCustom ? (
              <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://..." aria-label="Banner custom link" className="w-full rounded-xl border border-line px-3 py-2" />
            ) : null}
          </>
        )}
        {isCartKind(kind) ? (
          <input value={minCart} onChange={(e) => setMinCart(e.target.value)} inputMode="decimal" placeholder="Cart must be at least Rs (optional)" aria-label="Minimum cart" className="w-full rounded-xl border border-line px-3 py-2" />
        ) : null}

        {isItemKind(kind) ? (
          <div className="space-y-1.5">
            <p className="m-0 font-bold text-ink">Applies to</p>
            <div className="flex flex-wrap gap-1.5">
              {(categoriesQuery.data ?? []).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => toggleId(categoryIds, setCategoryIds, c.id)}
                  className={`rounded-full border px-2.5 py-1 font-bold ${categoryIds.includes(c.id) ? 'border-brand bg-tint text-brand' : 'border-line text-ink'}`}
                >
                  {c.name}
                </button>
              ))}
            </div>
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a product" aria-label="Find a product" className="w-full rounded-xl border border-line px-3 py-2" />
            <ul className="m-0 max-h-40 space-y-0.5 overflow-auto p-0">
              {matches.map((l) => (
                <li key={l.id} className="list-none">
                  <label className="flex items-center gap-2 font-semibold text-ink">
                    <input type="checkbox" checked={listingIds.includes(l.id)} onChange={() => toggleId(listingIds, setListingIds, l.id)} />
                    {l.title}
                  </label>
                </li>
              ))}
            </ul>
            <p className="m-0 text-muted">{listingIds.length} products and {categoryIds.length} categories picked</p>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-2">
          <label className="font-bold text-ink">
            Starts
            <input type="datetime-local" value={starts} onChange={(e) => setStarts(e.target.value)} className="mt-1 w-full rounded-xl border border-line px-2 py-2" />
          </label>
          <label className="font-bold text-ink">
            Ends
            <input type="datetime-local" value={ends} onChange={(e) => setEnds(e.target.value)} className="mt-1 w-full rounded-xl border border-line px-2 py-2" />
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="rounded-xl bg-cta px-4 py-2 font-bold text-white">
            {editingId ? 'Save changes and go live' : 'Save and go live'}
          </button>
          <button
            type="button"
            onClick={(e) => void create(e as unknown as FormEvent, 'PAUSED')}
            className="rounded-xl bg-tint px-4 py-2 font-bold text-ink"
          >
            Save as draft
          </button>
          {editingId ? (
            <button type="button" onClick={cancelEdit} className="rounded-xl bg-tint px-4 py-2 font-bold text-ink">
              Cancel
            </button>
          ) : null}
        </div>
      </form>

      <div className="space-y-1.5">
        {offers.length === 0 ? <p className="m-0 font-bold text-muted">No offers yet.</p> : null}
        {offers.map((o) => {
          const st = state(o, now);
          return (
            <div key={o.id} className="flex items-center justify-between gap-2 rounded-xl border border-line bg-white p-2.5">
              <div className="min-w-0">
                <p className="m-0 truncate font-extrabold text-ink">{o.title}</p>
                <p className="m-0 text-[10px] text-muted">
                  {offerSummary(o)} · {new Date(o.starts_at).toLocaleDateString('en-IN')} to{' '}
                  {o.ends_at ? new Date(o.ends_at).toLocaleDateString('en-IN') : 'open'}
                </p>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <span className="rounded-full bg-tint px-2 py-1 text-[10px] font-bold text-brand">{st}</span>
                <button type="button" onClick={() => edit(o)} className="rounded-lg bg-tint px-2 py-1 text-[10px] font-bold text-ink">
                  Edit
                </button>
                <button type="button" onClick={() => void toggle(o)} className="rounded-lg bg-tint px-2 py-1 text-[10px] font-bold text-ink">
                  {o.status === 'LIVE' ? 'Pause' : 'Go live'}
                </button>
                <button type="button" onClick={() => void remove(o)} className="rounded-lg bg-error-bg px-2 py-1 text-[10px] font-bold text-error">
                  Delete
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
