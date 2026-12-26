import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { RestaurantKitchenDesk } from '@/features/restaurant-desk/RestaurantKitchenDesk';
import { useTownContext } from '@/features/town-discovery';
import { shopRepository } from '@/shared/config/container';
import { formatPaiseToInr } from '@/shared/lib/format';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { confirmDialog } from '@/shared/ui/ConfirmDialog';

type Tab = 'orders' | 'menu' | 'profile';

interface DishRow {
  readonly id: string;
  readonly title: string;
  readonly description: string | null;
  readonly category: string;
  readonly price_paise: number;
  readonly is_available: boolean;
}

interface ShopRow {
  readonly id: string;
  readonly town_id: string;
  readonly name: string;
  readonly phone_whatsapp: string;
  readonly address_line: string;
  readonly is_open: boolean;
  readonly is_verified: boolean;
  readonly category: string | null;
  readonly opens_at: string | null;
  readonly closes_at: string | null;
}

function isFoodShop(shop: { readonly category: string | null }): boolean {
  return !shop.category || /restaurant|food/i.test(shop.category);
}

function describe(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message);
  return 'Something went wrong.';
}

/** The restaurant owner's own screen: kitchen orders, menu and restaurant profile. */
export function RestaurantOwnerPage() {
  const { user, openAuthModal, capabilities } = useAuth();
  const [params] = useSearchParams();
  const isAdmin = capabilities.isAdmin;
  const { activeTown, launchedTowns } = useTownContext();
  const client = getSupabaseClient();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('orders');
  const [selectedId, setSelectedId] = useState<string | null>(params.get('shop'));

  const shopsQuery = useQuery({
    queryKey: ['restaurant-owner', 'shops', user?.id, isAdmin],
    enabled: user !== null,
    queryFn: async () => {
      // Admin can act as any restaurant; an owner sees only their own.
      let q = client
        .from('shops')
        .select('id, town_id, name, phone_whatsapp, address_line, is_open, is_verified, category, opens_at, closes_at, is_hub');
      if (!isAdmin) q = q.eq('owner_id', user?.id ?? '');
      const { data, error } = await q
        .eq('is_hub', false)
        .is('deleted_at', null)
        .order('created_at');
      if (error) throw error;
      return (data ?? []) as ShopRow[];
    },
  });

  if (!user) {
    return (
      <div className="mx-auto max-w-md space-y-3 p-6 text-center">
        <h1 className="m-0 text-lg font-extrabold text-ink">My restaurant</h1>
        <p className="m-0 text-sm text-muted">Sign in to manage your restaurant.</p>
        <button type="button" onClick={() => openAuthModal()} className="rounded-xl bg-brand px-4 py-2 font-bold text-white">
          Sign in
        </button>
      </div>
    );
  }

  const shops = shopsQuery.data ?? [];
  const shop = shops.find((s) => s.id === selectedId) ?? shops[0] ?? null;
  const refreshShops = () => void queryClient.invalidateQueries({ queryKey: ['restaurant-owner'] });

  if (shopsQuery.isLoading) {
    return <p className="p-6 text-sm font-bold text-muted">Loading your restaurant…</p>;
  }

  if (!shop) {
    return (
      <Register
        ownerId={user.id}
        townId={(activeTown ?? launchedTowns[0])?.id ?? ''}
        lat={(activeTown ?? launchedTowns[0])?.lat ?? 16.5011}
        lng={(activeTown ?? launchedTowns[0])?.lng ?? 77.5}
        onDone={refreshShops}
      />
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-3 p-3 pb-24 md:max-w-5xl md:space-y-4 md:p-0 md:pb-10">
      <header className="space-y-1 rounded-2xl border border-line bg-white p-4">
        {isAdmin ? <p className="m-0 rounded-lg bg-gold px-2.5 py-1 text-[11px] font-bold text-ink">Admin mode: you are managing this {isFoodShop(shop) ? 'restaurant' : 'shop'} for the owner.</p> : null}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="m-0 truncate text-lg font-extrabold text-ink">{shop.name}</h1>
            <p className="m-0 text-xs text-muted">
              {shop.is_verified ? (isFoodShop(shop) ? 'Verified restaurant' : 'Verified shop') : 'Waiting for Mana Oori to verify'} · {shop.is_open ? 'Open for orders' : 'Closed'}
            </p>
          </div>
          {shops.length > 1 ? (
            <select value={shop.id} onChange={(e) => setSelectedId(e.target.value)} aria-label="Restaurant" className="rounded-lg border border-line px-2 py-1 text-xs">
              {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          ) : null}
        </div>
        <div role="group" aria-label="Restaurant sections" className="flex gap-1 pt-2">
          {([['orders', 'Orders'], ['menu', isFoodShop(shop) ? 'Menu' : 'Products'], ['profile', 'Profile']] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-current={tab === id ? 'page' : undefined}
              className={`flex-1 rounded-xl px-3 py-2 text-xs font-bold ${tab === id ? 'bg-brand text-white' : 'bg-tint text-brand'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {tab === 'orders' ? <RestaurantKitchenDesk shopId={shop.id} /> : null}
      {tab === 'menu' ? <MenuTab shopId={shop.id} townId={shop.town_id} food={isFoodShop(shop)} /> : null}
      {tab === 'profile' ? <ProfileTab shop={shop} onSaved={refreshShops} /> : null}
    </div>
  );
}

function Register({
  ownerId,
  townId,
  lat,
  lng,
  onDone,
}: {
  readonly ownerId: string;
  readonly townId: string;
  readonly lat: number;
  readonly lng: number;
  readonly onDone: () => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await shopRepository.createShop(ownerId, {
      townId,
      name,
      shopKind: 'RETAIL',
      category: 'Restaurant',
      phoneWhatsapp: phone,
      addressLine: address,
      lat,
      lng,
      deliveryRadiusMeters: 10000,
      minOrderPaise: 0,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    onDone();
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="mx-auto max-w-md space-y-3 p-4">
      <h1 className="m-0 text-lg font-extrabold text-ink">Register your restaurant</h1>
      <p className="m-0 text-xs text-muted">Mana Oori verifies it before customers can order. After that you manage your own menu and orders here.</p>
      {error ? <p role="alert" className="m-0 rounded-xl border border-error/40 bg-error-bg px-3 py-2 text-xs font-bold text-error">{error}</p> : null}
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Restaurant name" aria-label="Restaurant name" className="w-full rounded-xl border border-line px-3 py-2 text-sm" />
      <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="WhatsApp number" aria-label="WhatsApp number" className="w-full rounded-xl border border-line px-3 py-2 text-sm" />
      <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Address" aria-label="Address" className="w-full rounded-xl border border-line px-3 py-2 text-sm" />
      <button type="submit" disabled={busy} className="w-full rounded-xl bg-brand px-4 py-2.5 font-bold text-white disabled:opacity-50">
        {busy ? 'Registering…' : 'Register restaurant'}
      </button>
    </form>
  );
}

function ProfileTab({ shop, onSaved }: { readonly shop: ShopRow; readonly onSaved: () => void }) {
  const client = getSupabaseClient();
  const [name, setName] = useState(shop.name);
  const [phone, setPhone] = useState(shop.phone_whatsapp);
  const [address, setAddress] = useState(shop.address_line);
  const [opens, setOpens] = useState((shop.opens_at ?? '').slice(0, 5));
  const [closes, setCloses] = useState((shop.closes_at ?? '').slice(0, 5));
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim() || !address.trim()) {
      setError('Name, phone and address are required.');
      return;
    }
    const { error: err } = await client
      .from('shops')
      .update({
        name: name.trim(),
        phone_whatsapp: phone.trim(),
        address_line: address.trim(),
        opens_at: opens || null,
        closes_at: closes || null,
      })
      .eq('id', shop.id);
    if (err) {
      setError(describe(err));
      setMessage(null);
      return;
    }
    setError(null);
    setMessage('Saved.');
    onSaved();
  };

  const toggleOpen = async () => {
    setToggling(true);
    try {
      const { error: err } = await client.from('shops').update({ is_open: !shop.is_open }).eq('id', shop.id);
      setError(err ? describe(err) : null);
      if (!err) setMessage(shop.is_open ? 'Restaurant closed.' : 'Restaurant opened.');
      onSaved();
    } finally {
      setToggling(false);
    }
  };

  return (
    <section aria-label="Restaurant profile" className="space-y-3 rounded-2xl border border-line bg-white p-4 text-sm">
      {message ? <p role="status" className="m-0 rounded-xl border border-success/40 bg-success-bg px-3 py-2 text-xs font-bold text-success">{message}</p> : null}
      {error ? <p role="alert" className="m-0 rounded-xl border border-error/40 bg-error-bg px-3 py-2 text-xs font-bold text-error">{error}</p> : null}
      <button type="button" disabled={toggling} onClick={() => void toggleOpen()} className={`w-full rounded-xl px-4 py-2.5 font-extrabold disabled:opacity-60 ${shop.is_open ? 'bg-success-bg text-success border border-success/40' : 'bg-error-bg text-error border border-error/40'}`}>
        {toggling ? 'Updating…' : shop.is_open ? 'Open for orders. Tap to close' : 'Closed. Tap to open'}
      </button>
      <form onSubmit={(e) => void save(e)} className="space-y-2">
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Restaurant name" className="w-full rounded-xl border border-line px-3 py-2" />
        <input value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="WhatsApp number" className="w-full rounded-xl border border-line px-3 py-2" />
        <input value={address} onChange={(e) => setAddress(e.target.value)} aria-label="Address" className="w-full rounded-xl border border-line px-3 py-2" />
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs font-bold text-muted">Opens<input type="time" value={opens} onChange={(e) => setOpens(e.target.value)} className="mt-1 block w-full rounded-xl border border-line px-3 py-2" /></label>
          <label className="text-xs font-bold text-muted">Closes<input type="time" value={closes} onChange={(e) => setCloses(e.target.value)} className="mt-1 block w-full rounded-xl border border-line px-3 py-2" /></label>
        </div>
        <button type="submit" className="w-full rounded-xl bg-brand px-4 py-2.5 font-bold text-white">Save profile</button>
      </form>
    </section>
  );
}

function MenuTab({ shopId, townId, food }: { readonly shopId: string; readonly townId: string; readonly food: boolean }) {
  const item = food ? 'dish' : 'product';
  const Item = food ? 'Dish' : 'Product';
  const client = getSupabaseClient();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(food ? 'Main course' : 'General');
  const [price, setPrice] = useState('');
  const [error, setError] = useState<string | null>(null);

  const menuQuery = useQuery({
    queryKey: ['restaurant-owner', 'menu', shopId],
    queryFn: async () => {
      const { data, error: err } = await client
        .from('listings')
        .select('id, title, description, category, price_paise, is_available')
        .eq('shop_id', shopId)
        .is('deleted_at', null)
        .order('category')
        .order('title');
      if (err) throw err;
      return (data ?? []) as DishRow[];
    },
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['restaurant-owner', 'menu', shopId] });

  const reset = () => {
    setEditing(null);
    setTitle('');
    setDescription('');
    setPrice('');
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const rupees = Number(price);
    if (!title.trim() || !Number.isFinite(rupees) || rupees < 0 || price.trim() === '') {
      setError(`Enter a ${item} name and a price.`);
      return;
    }
    const fields = {
      title: title.trim(),
      description: description.trim() || null,
      category: category.trim() || (food ? 'Main course' : 'General'),
      price_paise: Math.round(rupees * 100),
    };
    const { error: err } = editing
      ? await client.from('listings').update(fields).eq('id', editing).eq('shop_id', shopId)
      : await client.from('listings').insert({
          ...fields,
          shop_id: shopId,
          town_id: townId,
          listing_type: 'PRODUCT',
          unit_label: '1 plate',
          stock_qty: 999,
          is_available: true,
        });
    if (err) {
      setError(describe(err));
      return;
    }
    setError(null);
    reset();
    refresh();
  };

  const setAvailable = async (d: DishRow, value: boolean) => {
    const { error: err } = await client.from('listings').update({ is_available: value }).eq('id', d.id).eq('shop_id', shopId);
    setError(err ? describe(err) : null);
    refresh();
  };

  const remove = async (d: DishRow) => {
    const ok = await confirmDialog({ title: `Delete "${d.title}"?`, message: food ? 'It is removed from your menu.' : 'It is removed from your products.', danger: true });
    if (!ok) return;
    const { error: err } = await client
      .from('listings')
      .update({ deleted_at: new Date().toISOString(), is_available: false })
      .eq('id', d.id)
      .eq('shop_id', shopId);
    setError(err ? describe(err) : null);
    refresh();
  };

  const dishes = menuQuery.data ?? [];
  return (
    <section aria-label="Menu" className="space-y-3 text-sm">
      {error ? <p role="alert" className="m-0 rounded-xl border border-error/40 bg-error-bg px-3 py-2 text-xs font-bold text-error">{error}</p> : null}
      <form onSubmit={(e) => void save(e)} className="space-y-2 rounded-2xl border border-line bg-white p-4">
        <h2 className="m-0 text-sm font-extrabold text-ink">{editing ? `Edit ${item}` : `Add a ${item}`}</h2>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`${Item} name`} aria-label={`${Item} name`} className="w-full rounded-xl border border-line px-3 py-2" />
        <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short description (optional)" aria-label={`${Item} description`} className="w-full rounded-xl border border-line px-3 py-2" />
        <div className="grid grid-cols-2 gap-2">
          <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Section" aria-label={`${Item} section`} className="rounded-xl border border-line px-3 py-2" />
          <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="Price in rupees" aria-label={`${Item} price`} className="rounded-xl border border-line px-3 py-2" />
        </div>
        <div className="flex gap-2">
          <button type="submit" className="flex-1 rounded-xl bg-brand px-4 py-2.5 font-bold text-white">{editing ? `Save ${item}` : `Add ${item}`}</button>
          {editing ? <button type="button" onClick={reset} className="rounded-xl bg-tint px-4 py-2.5 font-bold text-brand">Cancel</button> : null}
        </div>
      </form>
      {dishes.length === 0 && !menuQuery.isLoading ? <p className="m-0 font-bold text-muted">{food ? 'No dishes yet. Add your first dish above.' : 'No products yet. Add your first product above.'}</p> : null}
      <div className="space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
      {dishes.map((d) => (
        <div key={d.id} className="flex items-center justify-between gap-2 rounded-xl border border-line bg-white p-3">
          <div className="min-w-0">
            <p className={`m-0 truncate font-extrabold ${d.is_available ? 'text-ink' : 'text-muted line-through'}`}>{d.title}</p>
            <p className="m-0 text-[11px] text-muted">{d.category} · {formatPaiseToInr(d.price_paise)}{d.is_available ? '' : ' · Sold out'}</p>
          </div>
          <div className="flex shrink-0 gap-1 text-xs">
            <button type="button" onClick={() => { setEditing(d.id); setTitle(d.title); setDescription(d.description ?? ''); setCategory(d.category); setPrice(String(d.price_paise / 100)); }} className="rounded-lg bg-tint px-2.5 py-1.5 font-bold text-brand">Edit</button>
            <button type="button" onClick={() => void setAvailable(d, !d.is_available)} className="rounded-lg bg-tint px-2.5 py-1.5 font-bold text-brand">{d.is_available ? 'Sold out' : 'Available'}</button>
            <button type="button" onClick={() => void remove(d)} className="rounded-lg bg-error-bg px-2.5 py-1.5 font-bold text-error">Delete</button>
          </div>
        </div>
      ))}
      </div>
    </section>
  );
}
