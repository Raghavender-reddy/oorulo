import { MapPin, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { BuyerAddress } from '@/entities/order';
import type { Town } from '@/entities/town';
import { useAuth } from '@/features/auth';
import {
  isValidPhone,
  normalizePhone,
} from '@/features/checkout/model/checkoutRules';
import { LocationPickerMap } from '@/features/geo-map/ui/LocationPickerMap';
import { orderRepository, townRepository } from '@/shared/config/container';
import { getFreshDeviceFix } from '@/shared/lib/deviceLocation';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { confirmDialog } from '@/shared/ui/ConfirmDialog';
import { CustomerScreen, EmptyState, PrimaryButton, ScreenHeader } from './kit';

type PinStatus = 'idle' | 'checking' | 'ok' | 'far' | 'error';
const LABELS = ['Home', 'Work', 'Other'] as const;

const inputClass = 'w-full rounded-xl border border-line px-3 py-2.5 text-sm font-medium';

/**
 * Saved delivery addresses on their own screen: list, set default, delete, add.
 * Checkout only picks one of these. Delivery area is checked on the pin, not on the phone's GPS.
 */
export function AddressBookScreen({ town }: { readonly town: Town }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const backToCheckout = params.get('next') === 'checkout';
  const { user, profile, openAuthModal } = useAuth();
  const [addresses, setAddresses] = useState<BuyerAddress[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [label, setLabel] = useState<(typeof LABELS)[number]>('Home');
  const [house, setHouse] = useState('');
  const [street, setStreet] = useState('');
  const [landmark, setLandmark] = useState('');
  const [forOther, setForOther] = useState(false);
  const [name, setName] = useState(profile?.full_name ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [pin, setPin] = useState<{ lat: number; lng: number }>({ lat: town.lat, lng: town.lng });
  const [pinStatus, setPinStatus] = useState<PinStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    if (!user) return;
    const res = await orderRepository.listSavedAddresses(user.id);
    if (res.ok) setAddresses(res.value);
    setLoaded(true);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // The pin starts at the phone's location when it is shared; it never blocks anything.
  useEffect(() => {
    if (!adding || editingId) return;
    let active = true;
    void getFreshDeviceFix().then((fix) => {
      if (active && fix.ok) setPin({ lat: fix.value.lat, lng: fix.value.lng });
    });
    return () => {
      active = false;
    };
  }, [adding, editingId]);

  useEffect(() => {
    if (!adding) return;
    let active = true;
    setPinStatus('checking');
    void townRepository.checkEligibility(pin.lat, pin.lng, 0).then((res) => {
      if (!active) return;
      if (!res.ok) {
        setPinStatus('error');
        return;
      }
      const e = res.value;
      const inside = e.eligible || e.reason === 'outside_hours' || e.reason === 'paused';
      setPinStatus(inside ? 'ok' : e.reason === 'outside_area' ? 'far' : 'error');
    });
    return () => {
      active = false;
    };
  }, [adding, pin.lat, pin.lng]);

  if (!user) {
    return (
      <CustomerScreen>
        <ScreenHeader title="My addresses" />
        <div className="px-4 py-8">
          <EmptyState
            title="Sign in to save addresses"
            body="Your delivery addresses are saved to your account."
            action={<PrimaryButton onClick={() => openAuthModal()}>Sign in</PrimaryButton>}
          />
        </div>
      </CustomerScreen>
    );
  }

  const resetForm = () => {
    setHouse('');
    setStreet('');
    setLandmark('');
    setForOther(false);
    setError(null);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const contactName = name.trim();
    const contactPhone = normalizePhone(phone);
    if (!house.trim() || !street.trim()) {
      setError('Enter the house or flat number and the street or colony.');
      return;
    }
    if (forOther && contactName.length < 2) {
      setError('Enter the receiver’s name.');
      return;
    }
    if (!isValidPhone(contactPhone)) {
      setError(forOther ? 'Enter the receiver’s 10-digit number.' : 'Enter a valid 10-digit number.');
      return;
    }
    if (pinStatus === 'far') {
      setError('This place is outside our delivery area. Move the pin closer to the town.');
      return;
    }
    setBusy(true);
    if (editingId) {
      const addressLine = [house.trim(), street.trim()].join(', ');
      const { error: updateError } = await getSupabaseClient()
        .from('buyer_addresses')
        .update({
          label: forOther ? `For ${contactName}`.slice(0, 40) : label,
          address_line: addressLine,
          landmark: landmark.trim() || null,
          phone: contactPhone,
          lat: pin.lat,
          lng: pin.lng,
          receiver_name: forOther ? contactName : null,
          receiver_phone: forOther ? contactPhone : null,
        })
        .eq('id', editingId);
      setBusy(false);
      if (updateError) {
        setError('Could not save the changes. Try again.');
        return;
      }
      setAdding(false);
      setEditingId(null);
      resetForm();
      setMessage('Address updated.');
      await load();
      return;
    }
    const res = await orderRepository.saveAddress(user.id, {
      label: forOther ? `For ${contactName}`.slice(0, 40) : label,
      houseNo: house.trim(),
      addressLine: [house.trim(), street.trim()].join(', '),
      landmark: landmark.trim() || undefined,
      phone: contactPhone,
      // The first address, and any address for yourself, becomes the default.
      isDefault: !forOther,
      lat: pin.lat,
      lng: pin.lng,
      townId: town.id,
      receiverName: forOther ? contactName : undefined,
      receiverPhone: forOther ? contactPhone : undefined,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setAdding(false);
    resetForm();
    setMessage('Address saved.');
    if (backToCheckout) {
      navigate(`/t/${town.slug}/address`, { replace: true });
      return;
    }
    await load();
  };

  const startEdit = (a: BuyerAddress) => {
    const parts = a.address_line.split(', ');
    setEditingId(a.id);
    setHouse(parts[0] ?? '');
    setStreet(parts.slice(1).join(', '));
    setLandmark(a.landmark ?? '');
    setForOther(Boolean(a.receiver_name));
    setName(a.receiver_name ?? profile?.full_name ?? '');
    setPhone(a.receiver_phone ?? a.phone);
    if (typeof a.lat === 'number' && typeof a.lng === 'number') setPin({ lat: a.lat, lng: a.lng });
    setLabel(a.label === 'Work' || a.label === 'Other' ? a.label : 'Home');
    setError(null);
    setAdding(true);
  };

  const makeDefault = async (a: BuyerAddress) => {
    const client = getSupabaseClient();
    const { error: err } = await client
      .from('buyer_addresses')
      .update({ is_default: true })
      .eq('id', a.id)
      .eq('user_id', user.id);
    if (err) {
      setMessage('Could not change the default address.');
      return;
    }
    await client
      .from('buyer_addresses')
      .update({ is_default: false })
      .eq('user_id', user.id)
      .neq('id', a.id);
    setMessage('Default address changed.');
    await load();
  };

  const remove = async (a: BuyerAddress) => {
    const ok = await confirmDialog({ title: `Remove the ${a.label} address?`, confirmLabel: 'Remove', danger: true });
    if (!ok) return;
    const res = await orderRepository.deleteAddress(a.id);
    setMessage(res.ok ? 'Address removed.' : 'Could not remove this address.');
    await load();
  };

  const showForm = adding || (loaded && addresses.length === 0);

  return (
    <CustomerScreen>
      <ScreenHeader
        title="My addresses"
        subtitle={`${addresses.length} saved`}
        onBack={() => navigate(backToCheckout ? '/cart' : '/profile')}
      />
      <div className="space-y-3 px-4 py-4 pb-28 md:mt-4 md:space-y-5 md:px-0 md:py-0">
        {message ? <p role="status" className="m-0 rounded-[14px] border border-success/40 bg-success-bg px-3 py-2 text-[12px] font-bold text-success">{message}</p> : null}

        <div className="space-y-3 md:grid md:grid-cols-2 md:gap-4 md:space-y-0">
        {addresses.map((a) => (
          <div key={a.id} className="space-y-2 rounded-2xl border border-line bg-white p-3.5 md:p-4 md:shadow-2xs">
            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-cta" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[13px] font-extrabold text-ink">
                  {a.label}{a.is_default ? ' · Default' : ''}{a.receiver_name ? ` · ${a.receiver_name}` : ''}
                </p>
                <p className="m-0 mt-0.5 text-[12px] text-muted">{[a.address_line, a.landmark].filter(Boolean).join(', ')}</p>
                <p className="m-0 text-[12px] text-muted">{a.phone}</p>
              </div>
            </div>
            <div className="flex gap-2 text-[12px] font-extrabold">
              {!a.is_default ? (
                <button type="button" onClick={() => void makeDefault(a)} className="rounded-lg bg-tint px-3 py-1.5 text-brand">Make default</button>
              ) : null}
              <button type="button" onClick={() => startEdit(a)} className="rounded-lg bg-tint px-3 py-1.5 text-brand">Edit</button>
              <button type="button" onClick={() => void remove(a)} aria-label={`Delete ${a.label}`} className="inline-flex items-center gap-1 rounded-lg bg-error-bg px-3 py-1.5 text-error">
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Delete
              </button>
            </div>
          </div>
        ))}
        </div>

        {!showForm ? (
          <button type="button" onClick={() => setAdding(true)} className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-brand/40 bg-white py-3 text-[13px] font-extrabold text-brand transition hover:bg-tint md:w-auto md:px-6">
            <Plus className="h-4 w-4" aria-hidden="true" />Add a new address
          </button>
        ) : (
          <form onSubmit={(e) => void save(e)} className="space-y-2.5 rounded-2xl border border-line bg-white p-3.5 md:grid md:grid-cols-2 md:items-start md:gap-6 md:space-y-0 md:p-6 md:shadow-2xs">
            <div className="space-y-2">
              <h2 className="m-0 text-[14px] font-extrabold text-ink md:text-base">{editingId ? 'Edit address' : 'New address'}</h2>
              {error ? <p role="alert" className="m-0 rounded-xl border border-error/40 bg-error-bg px-3 py-2 text-[12px] font-bold text-error">{error}</p> : null}
              <div className="space-y-1">
                <p className="m-0 text-[12px] font-bold text-muted">Pin the delivery place</p>
                <LocationPickerMap lat={pin.lat} lng={pin.lng} onChange={(c) => setPin({ lat: c.lat, lng: c.lng })} />
                <p className={`m-0 text-[12px] font-bold ${pinStatus === 'far' ? 'text-error' : 'text-muted'}`}>
                  {pinStatus === 'far' ? 'Outside our delivery area. Move the pin closer to the town.' : pinStatus === 'ok' ? 'We deliver here.' : pinStatus === 'checking' ? 'Checking…' : ' '}
                </p>
              </div>
            </div>
            <div className="space-y-2.5 md:pt-7">
              <label className="flex items-center gap-2 text-[12px] font-bold text-ink">
                <input type="checkbox" checked={forOther} onChange={(e) => { setForOther(e.target.checked); setName(e.target.checked ? '' : (profile?.full_name ?? '')); setPhone(e.target.checked ? '' : (profile?.phone ?? '')); }} />
                This address is for someone else
              </label>
              {!forOther ? (
                <div className="flex gap-2">
                  {LABELS.map((l) => (
                    <button key={l} type="button" onClick={() => setLabel(l)} className={`rounded-full border px-3 py-1.5 text-[12px] font-bold ${label === l ? 'border-cta bg-tint text-brand' : 'border-line text-muted'}`}>{l}</button>
                  ))}
                </div>
              ) : null}
              <input value={house} onChange={(e) => setHouse(e.target.value)} placeholder="House or flat number" aria-label="House or flat number" className={inputClass} />
              <input value={street} onChange={(e) => setStreet(e.target.value)} placeholder="Street or colony" aria-label="Street or colony" className={inputClass} />
              <input value={landmark} onChange={(e) => setLandmark(e.target.value)} placeholder="Landmark (optional)" aria-label="Landmark" className={inputClass} />
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder={forOther ? 'Receiver name' : 'Your name'} aria-label={forOther ? 'Receiver name' : 'Your name'} className={inputClass} />
              <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder={forOther ? 'Receiver phone' : 'Your phone'} aria-label={forOther ? 'Receiver phone' : 'Your phone'} className={inputClass} />
              {error ? <p role="alert" className="m-0 rounded-xl border border-error/40 bg-error-bg px-3 py-2 text-[12px] font-bold text-error">{error}</p> : null}
              <PrimaryButton type="submit" disabled={busy || pinStatus === 'far'}>{busy ? 'Saving…' : editingId ? 'Save changes' : 'Save address'}</PrimaryButton>
              {addresses.length > 0 ? (
                <button type="button" onClick={() => { setAdding(false); setEditingId(null); resetForm(); }} className="w-full py-2 text-[12px] font-bold text-muted">Cancel</button>
              ) : null}
            </div>
          </form>
        )}
      </div>
    </CustomerScreen>
  );
}
