import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { formatPaiseToInr } from '@/shared/lib/format';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { rpcProblem, rupeesToPaise } from './ops';

interface RestaurantRow {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly address_line: string | null;
  readonly is_open: boolean;
  readonly is_verified: boolean;
  readonly dish_count: number;
}

interface DishRow {
  readonly id: string;
  readonly title: string;
  readonly category: string;
  readonly price_paise: number;
  readonly is_available: boolean;
}

/** Admin: every restaurant, open/verified switches, and its menu. */
export function RestaurantsPanel({ townId }: { readonly townId: string | null }) {
  const client = getSupabaseClient();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ['admin-restaurants', townId],
    queryFn: async () => {
      const { data, error: err } = await client.rpc('admin_restaurants', { p_town_id: townId });
      if (err) throw err;
      return (data ?? []) as RestaurantRow[];
    },
  });

  const setFlags = async (r: RestaurantRow, open: boolean, verified: boolean) => {
    const { error: err } = await client.rpc('admin_set_restaurant', { p_shop: r.id, p_open: open, p_verified: verified });
    setError(err ? rpcProblem(err) : null);
    void queryClient.invalidateQueries({ queryKey: ['admin-restaurants'] });
  };

  const rows = listQuery.data ?? [];
  return (
    <section aria-label="Restaurants" className="space-y-3 text-xs">
      {error ? <p role="alert" className="m-0 rounded-xl bg-error-bg px-3 py-2 font-bold text-error">{error}</p> : null}
      {listQuery.error ? <p role="alert" className="m-0 font-bold text-error">Could not load restaurants.</p> : null}
      {rows.length === 0 && !listQuery.isLoading ? <p className="m-0 font-bold text-muted">No restaurants yet.</p> : null}
      {rows.map((r) => (
        <div key={r.id} className="space-y-2 rounded-xl border border-line bg-white p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="m-0 truncate font-extrabold text-ink">{r.name}</p>
              <p className="m-0 text-[10px] text-muted">{r.address_line ?? 'no address'} · {r.dish_count} dishes</p>
            </div>
            <button type="button" onClick={() => setSelected(selected === r.id ? null : r.id)} className="rounded-lg bg-tint px-2.5 py-1 font-bold text-brand">
              {selected === r.id ? 'Close menu' : 'Menu'}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to={`/restaurant?shop=${r.id}`} className="rounded-lg bg-brand px-2.5 py-1 font-bold text-white">Manage as restaurant</Link>
            <button type="button" onClick={() => void setFlags(r, !r.is_open, r.is_verified)} className={`rounded-lg px-2.5 py-1 font-bold ${r.is_open ? 'bg-success-bg text-success border border-success/40' : 'bg-error-bg text-error border border-error/40'}`}>
              {r.is_open ? 'Open' : 'Closed'}
            </button>
            <button type="button" onClick={() => void setFlags(r, r.is_open, !r.is_verified)} className={`rounded-lg px-2.5 py-1 font-bold ${r.is_verified ? 'bg-success-bg text-success border border-success/40' : 'bg-warn-bg text-warn-ink border border-warn-ink/35'}`}>
              {r.is_verified ? 'Verified' : 'Not verified'}
            </button>
          </div>
          {selected === r.id ? <MenuEditor shopId={r.id} /> : null}
        </div>
      ))}
    </section>
  );
}

function MenuEditor({ shopId }: { readonly shopId: string }) {
  const client = getSupabaseClient();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Food');
  const [price, setPrice] = useState('');
  const [error, setError] = useState<string | null>(null);

  const menuQuery = useQuery({
    queryKey: ['admin-menu', shopId],
    queryFn: async () => {
      const { data, error: err } = await client.rpc('admin_menu', { p_shop: shopId });
      if (err) throw err;
      return (data ?? []) as DishRow[];
    },
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-menu', shopId] });
    void queryClient.invalidateQueries({ queryKey: ['admin-restaurants'] });
  };

  const save = async (e: FormEvent, available?: boolean) => {
    e.preventDefault();
    const paise = rupeesToPaise(price);
    if (!title.trim() || paise === null) {
      setError('Enter a dish name and a price.');
      return;
    }
    const { error: err } = await client.rpc('admin_save_dish', {
      p_shop: shopId,
      p_dish: editing,
      p_title: title.trim(),
      p_category: category.trim() || 'Food',
      p_price_paise: paise,
      p_available: available ?? true,
    });
    if (err) {
      setError(rpcProblem(err));
      return;
    }
    setError(null);
    setEditing(null);
    setTitle('');
    setPrice('');
    refresh();
  };

  const toggle = async (d: DishRow) => {
    const { error: err } = await client.rpc('admin_save_dish', {
      p_shop: shopId,
      p_dish: d.id,
      p_title: d.title,
      p_category: d.category,
      p_price_paise: d.price_paise,
      p_available: !d.is_available,
    });
    setError(err ? rpcProblem(err) : null);
    refresh();
  };

  const remove = async (d: DishRow) => {
    const { error: err } = await client.rpc('admin_delete_dish', { p_dish: d.id });
    setError(err ? rpcProblem(err) : null);
    refresh();
  };

  return (
    <div className="space-y-2 rounded-lg bg-tint/60 p-2.5">
      {error ? <p role="alert" className="m-0 font-bold text-error">{error}</p> : null}
      <form onSubmit={(e) => void save(e)} className="grid grid-cols-2 gap-2">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Dish name" aria-label="Dish name" className="col-span-2 rounded-lg border border-line bg-white px-3 py-2" />
        <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category" aria-label="Dish category" className="rounded-lg border border-line bg-white px-3 py-2" />
        <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="Price in rupees" aria-label="Dish price" className="rounded-lg border border-line bg-white px-3 py-2" />
        <button type="submit" className="col-span-2 rounded-lg bg-brand px-3 py-2 font-bold text-white">{editing ? 'Save dish' : 'Add dish'}</button>
      </form>
      {(menuQuery.data ?? []).map((d) => (
        <div key={d.id} className="flex items-center justify-between gap-2 rounded-lg bg-white p-2">
          <div className="min-w-0">
            <p className={`m-0 truncate font-bold ${d.is_available ? 'text-ink' : 'text-muted line-through'}`}>{d.title}</p>
            <p className="m-0 text-[10px] text-muted">{d.category} · {formatPaiseToInr(d.price_paise)}</p>
          </div>
          <div className="flex shrink-0 gap-1">
            <button type="button" onClick={() => { setEditing(d.id); setTitle(d.title); setCategory(d.category); setPrice(String(d.price_paise / 100)); }} className="rounded-md bg-tint px-2 py-1 font-bold text-brand">Edit</button>
            <button type="button" onClick={() => void toggle(d)} className="rounded-md bg-tint px-2 py-1 font-bold text-brand">{d.is_available ? 'Hide' : 'Show'}</button>
            <button type="button" onClick={() => void remove(d)} className="rounded-md bg-error-bg px-2 py-1 font-bold text-error">Delete</button>
          </div>
        </div>
      ))}
    </div>
  );
}
