import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { LocationPickerMap } from '@/features/geo-map/ui/LocationPickerMap';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { checkRules, DEFAULT_RULES, rulesFromSettings, type RulesForm } from './rules';

const KEYS = [
  'service_start_ist',
  'service_end_ist',
  'service_radius_meters',
  'delivery_fee_paise',
  'min_order_paise',
  'restaurant_sla_seconds',
  'cod_enabled',
  'upi_enabled',
  'auto_assign_riders',
  'auto_assign_enabled',
];

function problem(e: { message: string; code?: string }): string {
  return e.code === '42501' ? 'You do not have permission to change the rules.' : e.message;
}

/** Store rules and the open or closed switch. Values start from what is saved now. */
export function RulesPanel({ townId }: { readonly townId: string | null }) {
  const client = getSupabaseClient();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<RulesForm>(DEFAULT_RULES);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [confirmClose, setConfirmClose] = useState(false);
  const [editLocation, setEditLocation] = useState(false);
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);

  const rulesQuery = useQuery({
    queryKey: ['admin-rules'],
    queryFn: async () => {
      const { data, error: err } = await client.from('platform_settings').select('key, value').in('key', KEYS);
      if (err) throw err;
      return rulesFromSettings(new Map((data ?? []).map((r: { key: string; value: unknown }) => [r.key, r.value])));
    },
  });
  const hubQuery = useQuery({
    queryKey: ['admin-rules', 'hub', townId],
    queryFn: async () => {
      let q = client.from('shops').select('id, name, is_open').eq('is_hub', true);
      if (townId) q = q.eq('town_id', townId);
      const { data } = await q.limit(1).maybeSingle();
      return (data ?? null) as { id: string; name: string; is_open: boolean } | null;
    },
  });

  useEffect(() => {
    if (rulesQuery.data) setForm(rulesQuery.data);
  }, [rulesQuery.data]);

  const set = <K extends keyof RulesForm>(k: K, v: RulesForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);
    const check = checkRules(form);
    if (!check.ok) {
      setError(check.message);
      return;
    }
    setError(null);
    const { error: err } = await client.rpc('save_platform_rules', { p_rules: check.payload });
    if (err) {
      setError(problem(err));
      return;
    }
    setMessage('Rules saved. The customer app uses them now.');
    void queryClient.invalidateQueries({ queryKey: ['admin-rules'] });
    void queryClient.invalidateQueries({ queryKey: ['platform-config'] });
    void queryClient.invalidateQueries({ queryKey: ['hub-shop'] });
  };

  const setOpen = async (open: boolean) => {
    setMessage(null);
    const { error: err } = await client.rpc('set_store_open', {
      p_open: open,
      p_town_id: townId,
      p_reason: reason.trim() || null,
    });
    if (err) {
      setError(problem(err));
      return;
    }
    setError(null);
    setConfirmClose(false);
    setReason('');
    setMessage(open ? 'Store is open. Customers can order.' : 'Store is closed. Customers see the closed message.');
    void queryClient.invalidateQueries({ queryKey: ['admin-rules', 'hub'] });
    void queryClient.invalidateQueries({ queryKey: ['hub-shop'] });
  };

  const openLocationEditor = async () => {
    setMessage(null);
    setError(null);
    const { data } = await client.rpc('get_store_location', { p_town_id: townId });
    const row = (Array.isArray(data) ? data[0] : data) as { lat: number | null; lng: number | null } | null;
    setPin({ lat: row?.lat ?? 18.5436, lng: row?.lng ?? 77.5156 });
    setEditLocation(true);
  };

  const saveLocation = async () => {
    if (!pin) return;
    const { error: err } = await client.rpc('set_store_location', {
      p_town_id: townId,
      p_lat: pin.lat,
      p_lng: pin.lng,
    });
    if (err) {
      setError(problem(err));
      return;
    }
    setEditLocation(false);
    setMessage('Store location saved. Customers see it on the order map.');
  };

  const hub = hubQuery.data;
  const field = 'mt-1 w-full rounded-xl border border-line px-3 py-2';

  return (
    <section aria-label="Rules and store" className="space-y-3 text-xs">
      {message ? <p role="status" className="m-0 rounded-xl border border-success/40 bg-success-bg px-3 py-2 font-bold text-success">{message}</p> : null}
      {error ? <p role="alert" className="m-0 rounded-xl border border-error/40 bg-error-bg px-3 py-2 font-bold text-error">{error}</p> : null}
      {rulesQuery.error ? (
        <p role="alert" className="m-0 rounded-xl border border-error/40 bg-error-bg px-3 py-2 font-bold text-error">
          Could not load the rules.
        </p>
      ) : null}

      <div className="space-y-2 rounded-2xl border border-line bg-white p-4">
        <h2 className="m-0 text-sm font-extrabold text-ink">Store</h2>
        <p className="m-0 font-bold text-ink">
          {hub ? `${hub.name} is ${hub.is_open ? 'open' : 'closed'}` : 'No store found for this town.'}
        </p>
        {hub && hub.is_open ? (
          confirmClose ? (
            <div role="dialog" aria-label="Close the store" className="space-y-2 rounded-xl border border-error/30 bg-error-bg p-3">
              <p className="m-0 font-extrabold text-ink">Close the store now? Customers will not be able to order.</p>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason (optional)"
                aria-label="Reason for closing"
                className="w-full rounded-lg border border-line bg-white px-3 py-2"
              />
              <div className="flex gap-2">
                <button type="button" onClick={() => void setOpen(false)} className="rounded-lg bg-error px-3 py-1.5 font-bold text-white">
                  Close the store
                </button>
                <button type="button" onClick={() => setConfirmClose(false)} className="rounded-lg bg-white px-3 py-1.5 font-bold text-ink">
                  Keep open
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmClose(true)} className="rounded-xl bg-error-bg px-4 py-2 font-bold text-error">
              Close the store
            </button>
          )
        ) : null}
        {hub && !hub.is_open ? (
          <button type="button" onClick={() => void setOpen(true)} className="rounded-xl bg-cta px-4 py-2 font-bold text-white">
            Open the store
          </button>
        ) : null}
      </div>

      {hub ? (
        <div className="space-y-2 rounded-2xl border border-line bg-white p-4">
          <h2 className="m-0 text-sm font-extrabold text-ink">Store location</h2>
          <p className="m-0 text-muted">The shop pin customers see on their order map.</p>
          {editLocation && pin ? (
            <div className="space-y-2">
              <LocationPickerMap lat={pin.lat} lng={pin.lng} onChange={(c) => setPin({ lat: c.lat, lng: c.lng })} />
              <div className="flex gap-2">
                <button type="button" onClick={() => void saveLocation()} className="rounded-lg bg-cta px-3 py-1.5 font-bold text-white">
                  Save location
                </button>
                <button type="button" onClick={() => setEditLocation(false)} className="rounded-lg bg-white px-3 py-1.5 font-bold text-ink">
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => void openLocationEditor()} className="rounded-xl bg-tint px-4 py-2 font-bold text-brand">
              Set store location
            </button>
          )}
        </div>
      ) : null}

      <form onSubmit={(e) => void save(e)} className="space-y-2.5 rounded-2xl border border-line bg-white p-4">
        <h2 className="m-0 text-sm font-extrabold text-ink">Rules</h2>
        <div className="grid grid-cols-2 gap-2">
          <label className="font-bold text-ink">
            Opens (IST)
            <input type="time" value={form.start} onChange={(e) => set('start', e.target.value)} className={field} />
          </label>
          <label className="font-bold text-ink">
            Closes (IST)
            <input type="time" value={form.end} onChange={(e) => set('end', e.target.value)} className={field} />
          </label>
          <label className="font-bold text-ink">
            Delivery radius (km)
            <input inputMode="decimal" value={form.radiusKm} onChange={(e) => set('radiusKm', e.target.value)} className={field} />
          </label>
          <label className="font-bold text-ink">
            Delivery fee (Rs)
            <input inputMode="decimal" value={form.feeRs} onChange={(e) => set('feeRs', e.target.value)} className={field} />
          </label>
          <label className="font-bold text-ink">
            Minimum order (Rs)
            <input inputMode="decimal" value={form.minOrderRs} onChange={(e) => set('minOrderRs', e.target.value)} className={field} />
          </label>
          <label className="font-bold text-ink">
            Restaurant accept time (sec)
            <input inputMode="numeric" value={form.acceptSeconds} onChange={(e) => set('acceptSeconds', e.target.value)} className={field} />
          </label>
        </div>
        {([
          ['codEnabled', 'Cash at the door'],
          ['upiEnabled', 'UPI at the door'],
          ['autoAssign', 'Auto-assign riders'],
        ] as const).map(([k, label]) => (
          <label key={k} className="flex items-center justify-between rounded-xl bg-tint px-3 py-2 font-bold text-ink">
            {label}
            <input type="checkbox" checked={form[k]} onChange={(e) => set(k, e.target.checked)} />
          </label>
        ))}
        <button type="submit" className="rounded-xl bg-cta px-4 py-2 font-bold text-white">Save rules</button>
      </form>
    </section>
  );
}
