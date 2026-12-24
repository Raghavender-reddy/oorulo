import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { formatPaiseToInr } from '@/shared/lib/format';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { BTN_CANCEL, BTN_DANGER, BTN_SECONDARY, BTN_SUBMIT } from '@/shared/ui/buttonStyles';
import { confirmDialog } from '@/shared/ui/ConfirmDialog';
import { passwordLooksValid, phoneLooksValid, rpcProblem, rupeesToPaise } from './ops';
import { CredentialsCard, Notice, PasswordInput } from './StaffPanels';

interface RestaurantRow {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly address_line: string | null;
  readonly is_open: boolean;
  readonly is_verified: boolean;
  readonly dish_count: number;
  readonly owner_id: string;
  readonly category?: string | null;
}

interface DishRow {
  readonly id: string;
  readonly title: string;
  readonly category: string;
  readonly price_paise: number;
  readonly is_available: boolean;
}

const PARTNER_SERVICES = [
  { slug: 'food', label: 'Restaurant (Food)' },
  { slug: 'pharmacy', label: 'Pharmacy' },
  { slug: 'electronics', label: 'Electronics' },
  { slug: 'home_services', label: 'Home Services' },
] as const;

/** Admin: every restaurant, open/verified switches, and its menu. */
export function RestaurantsPanel({ townId }: { readonly townId: string | null }) {
  const [service, setService] = useState<string>('food');
  const client = getSupabaseClient();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [created, setCreated] = useState<{ phone: string; password: string } | null>(null);
  const [panel, setPanel] = useState<{ id: string; mode: 'edit' | 'password' } | null>(null);
  const [fName, setFName] = useState('');
  const [fPhone, setFPhone] = useState('');
  const [fAddress, setFAddress] = useState('');
  const [fPassword, setFPassword] = useState('');
  const [oName, setOName] = useState('');
  const [oPhone, setOPhone] = useState('');
  const [oPassword, setOPassword] = useState('');
  const [rName, setRName] = useState('');
  const [rAddress, setRAddress] = useState('');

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

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['admin-restaurants'] });

  const createRestaurant = async (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setCreated(null);
    if (!townId) return void setError('Pick a town first.');
    if (rName.trim().length < 2 || rAddress.trim().length < 3) return void setError('Enter the restaurant name and address.');
    if (oName.trim().length < 2) return void setError('Enter the owner name.');
    if (!phoneLooksValid(oPhone)) return void setError('Enter the owner 10 digit phone number.');
    if (!passwordLooksValid(oPassword)) return void setError('Password must be at least 6 characters.');
    const { error: err } = await client.rpc('admin_create_partner', {
      p_service: service,
      p_owner_phone: oPhone,
      p_owner_name: oName.trim(),
      p_password: oPassword,
      p_name: rName.trim(),
      p_address: rAddress.trim(),
      p_town_id: townId,
    });
    if (err) return void setError(rpcProblem(err));
    setError(null);
    setCreated({ phone: oPhone.replace(/\D/g, '').slice(-10), password: oPassword });
    setRName('');
    setRAddress('');
    setOName('');
    setOPhone('');
    setOPassword('');
    refresh();
  };

  const saveEdit = async (r: RestaurantRow) => {
    const { error: err } = await client.rpc('admin_update_restaurant', {
      p_shop: r.id,
      p_name: fName,
      p_phone: fPhone,
      p_address: fAddress,
    });
    if (err) return void setError(rpcProblem(err));
    setError(null);
    setPanel(null);
    setMessage('Restaurant updated.');
    refresh();
  };

  const resetOwnerPassword = async (r: RestaurantRow) => {
    if (!passwordLooksValid(fPassword)) return void setError('Password must be at least 6 characters.');
    const { error: err } = await client.rpc('admin_reset_password', { p_user_id: r.owner_id, p_password: fPassword });
    if (err) return void setError(rpcProblem(err));
    setError(null);
    setCreated({ phone: r.phone ?? '', password: fPassword });
    setPanel(null);
    setFPassword('');
  };

  const removeRestaurant = async (r: RestaurantRow) => {
    const ok = await confirmDialog({
      title: `Delete ${r.name}?`,
      message: 'It disappears for customers. Past orders stay in the records.',
      danger: true,
    });
    if (!ok) return;
    const { error: err } = await client.rpc('admin_delete_restaurant', { p_shop: r.id });
    if (err) return void setError(rpcProblem(err));
    setError(null);
    setMessage(`${r.name} deleted.`);
    refresh();
  };

  const rows = listQuery.data ?? [];
  return (
    <section aria-label="Restaurants" className="space-y-3 text-xs">
      <Notice message={message} error={error} />
      {created ? <CredentialsCard phone={created.phone} password={created.password} onClose={() => setCreated(null)} /> : null}
      <form onSubmit={(e) => void createRestaurant(e)} className="space-y-2 rounded-2xl border border-line bg-white p-4">
        <h2 className="m-0 text-sm font-extrabold text-ink">Add a partner shop</h2>
        <p className="m-0 text-muted">Creates the owner login (phone and password) and the shop. The owner then manages items from the My shop tab.</p>
        <select value={service} onChange={(e) => setService(e.target.value)} aria-label="Service" className="w-full rounded-xl border border-line bg-white px-3 py-2">
          {PARTNER_SERVICES.map((svc) => (
            <option key={svc.slug} value={svc.slug}>{svc.label}</option>
          ))}
        </select>
        <input value={rName} onChange={(e) => setRName(e.target.value)} placeholder="Shop name" aria-label="Restaurant name" className="w-full rounded-xl border border-line px-3 py-2" />
        <input value={rAddress} onChange={(e) => setRAddress(e.target.value)} placeholder="Shop address" aria-label="Restaurant address" className="w-full rounded-xl border border-line px-3 py-2" />
        <input value={oName} onChange={(e) => setOName(e.target.value)} placeholder="Owner name" aria-label="Owner name" className="w-full rounded-xl border border-line px-3 py-2" />
        <input value={oPhone} onChange={(e) => setOPhone(e.target.value)} inputMode="tel" placeholder="Owner phone number" aria-label="Owner phone" className="w-full rounded-xl border border-line px-3 py-2" />
        <PasswordInput value={oPassword} onChange={setOPassword} label="Owner password" />
        <button type="submit" className={`rounded-xl px-4 py-2 font-bold ${BTN_SUBMIT}`}>Create partner shop</button>
      </form>
      {listQuery.error ? <p role="alert" className="m-0 font-bold text-error">Could not load restaurants.</p> : null}
      {rows.length === 0 && !listQuery.isLoading ? <p className="m-0 font-bold text-muted">No partner shops yet.</p> : null}
      {rows.map((r) => (
        <div key={r.id} className="space-y-2 rounded-xl border border-line bg-white p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="m-0 truncate font-extrabold text-ink">
                {r.name}
                {r.category ? <span className="ml-1.5 rounded-full bg-tint px-2 py-0.5 text-[10px] font-bold text-brand">{r.category}</span> : null}
              </p>
              <p className="m-0 text-[10px] text-muted">{r.address_line ?? 'no address'} · {r.dish_count} dishes</p>
            </div>
            <button type="button" onClick={() => setSelected(selected === r.id ? null : r.id)} className="rounded-lg bg-tint px-2.5 py-1 font-bold text-brand">
              {selected === r.id ? 'Close menu' : 'Menu'}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => { setPanel({ id: r.id, mode: 'edit' }); setFName(r.name); setFPhone(r.phone ?? ''); setFAddress(r.address_line ?? ''); }} className={`rounded-lg px-2.5 py-1 font-bold ${BTN_SECONDARY}`}>Edit</button>
            <button type="button" onClick={() => { setPanel({ id: r.id, mode: 'password' }); setFPassword(''); }} className={`rounded-lg px-2.5 py-1 font-bold ${BTN_SECONDARY}`}>Reset password</button>
            <button type="button" onClick={() => void removeRestaurant(r)} className={`rounded-lg px-2.5 py-1 font-bold ${BTN_DANGER}`}>Delete</button>
            <Link to={`/restaurant?shop=${r.id}`} className="rounded-lg bg-brand px-2.5 py-1 font-bold text-white">Manage as restaurant</Link>
            <button type="button" onClick={() => void setFlags(r, !r.is_open, r.is_verified)} className={`rounded-lg px-2.5 py-1 font-bold ${r.is_open ? 'bg-success-bg text-success border border-success/40' : 'bg-error-bg text-error border border-error/40'}`}>
              {r.is_open ? 'Open' : 'Closed'}
            </button>
            <button type="button" onClick={() => void setFlags(r, r.is_open, !r.is_verified)} className={`rounded-lg px-2.5 py-1 font-bold ${r.is_verified ? 'bg-success-bg text-success border border-success/40' : 'bg-warn-bg text-warn-ink border border-warn-ink/35'}`}>
              {r.is_verified ? 'Verified' : 'Not verified'}
            </button>
          </div>
          {panel?.id === r.id ? (
            <div className="space-y-1.5 rounded-lg bg-tint p-2.5">
              {panel.mode === 'edit' ? (
                <>
                  <input value={fName} onChange={(e) => setFName(e.target.value)} aria-label="Restaurant name" className="w-full rounded-xl border border-line bg-white px-3 py-2" />
                  <input value={fPhone} onChange={(e) => setFPhone(e.target.value)} aria-label="Restaurant phone" className="w-full rounded-xl border border-line bg-white px-3 py-2" />
                  <input value={fAddress} onChange={(e) => setFAddress(e.target.value)} aria-label="Restaurant address" className="w-full rounded-xl border border-line bg-white px-3 py-2" />
                </>
              ) : (
                <PasswordInput value={fPassword} onChange={setFPassword} label="New owner password" />
              )}
              <div className="flex gap-2">
                <button type="button" onClick={() => void (panel.mode === 'edit' ? saveEdit(r) : resetOwnerPassword(r))} className={`rounded-lg px-3 py-1.5 font-bold ${BTN_SUBMIT}`}>
                  {panel.mode === 'edit' ? 'Save' : 'Set password'}
                </button>
                <button type="button" onClick={() => setPanel(null)} className={`rounded-lg px-3 py-1.5 font-bold ${BTN_CANCEL}`}>Cancel</button>
              </div>
            </div>
          ) : null}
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
