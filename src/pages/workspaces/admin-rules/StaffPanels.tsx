import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { BTN_CANCEL, BTN_DANGER, BTN_SECONDARY, BTN_SUBMIT } from '@/shared/ui/buttonStyles';
import { confirmDialog } from '@/shared/ui/ConfirmDialog';
import {
  generatePassword,
  passwordLooksValid,
  phoneLooksValid,
  rpcProblem,
  type RiderRow,
} from './ops';

const VEHICLES = ['BIKE', 'SCOOTER', 'EV_VAN', 'CYCLE'] as const;
const field = 'w-full rounded-xl border border-line bg-white px-3 py-2';

export function Notice({ message, error }: { readonly message: string | null; readonly error: string | null }) {
  return (
    <>
      {message ? <p role="status" className="m-0 rounded-xl border border-success/40 bg-success-bg px-3 py-2 text-xs font-bold text-success">{message}</p> : null}
      {error ? <p role="alert" className="m-0 rounded-xl border border-error/40 bg-error-bg px-3 py-2 text-xs font-bold text-error">{error}</p> : null}
    </>
  );
}

/** Shown once after an account is created or a password is reset, so the admin can tell the person. */
export function CredentialsCard({
  phone,
  password,
  onClose,
}: {
  readonly phone: string;
  readonly password: string;
  readonly onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const text = `Mana Oori login\nPhone: ${phone}\nPassword: ${password}`;
  return (
    <div role="status" className="space-y-1.5 rounded-xl border-2 border-success/50 bg-success-bg p-3 text-xs text-ink">
      <p className="m-0 font-extrabold text-success">Account ready. Tell the person these details:</p>
      <p className="m-0">Phone: <b>{phone}</b></p>
      <p className="m-0">Password: <b>{password}</b></p>
      <p className="m-0 text-muted">They sign in from the app with the phone number and this password. You will not see the password again.</p>
      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(text).then(() => setCopied(true));
          }}
          className={`rounded-lg px-3 py-1.5 font-bold ${BTN_SECONDARY}`}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button type="button" onClick={onClose} className={`rounded-lg px-3 py-1.5 font-bold ${BTN_CANCEL}`}>Done</button>
      </div>
    </div>
  );
}

export function PasswordInput({
  value,
  onChange,
  label = 'Password',
}: {
  readonly value: string;
  readonly onChange: (v: string) => void;
  readonly label?: string;
}) {
  return (
    <div className="flex gap-2">
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder="Password (min 6)" aria-label={label} className={field} />
      <button type="button" onClick={() => onChange(generatePassword())} className={`shrink-0 rounded-xl px-3 py-2 font-bold ${BTN_SECONDARY}`}>
        Generate
      </button>
    </div>
  );
}

/** Admin creates riders with a phone number and password, and can edit, reset the password, block or remove them. */
export function RidersPanel({ townId }: { readonly townId: string | null }) {
  const client = getSupabaseClient();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [vehicle, setVehicle] = useState<string>('BIKE');
  const [plate, setPlate] = useState('');
  const [created, setCreated] = useState<{ phone: string; password: string } | null>(null);
  const [open, setOpen] = useState<{ id: string; mode: 'edit' | 'block' | 'password' } | null>(null);
  const [text, setText] = useState('');
  const [editVehicle, setEditVehicle] = useState('BIKE');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ridersQuery = useQuery({
    queryKey: ['admin-riders'],
    queryFn: async () => {
      const { data, error: err } = await client.rpc('admin_riders');
      if (err) throw err;
      const rows = (data ?? []) as RiderRow[];
      return rows.filter((row, i) => rows.findIndex((x) => x.id === row.id) === i);
    },
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['admin-riders'] });
  const fail = (e: { message: string; code?: string } | null): boolean => {
    setError(e ? rpcProblem(e) : null);
    return Boolean(e);
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setCreated(null);
    if (name.trim().length < 2) return void setError('Enter the rider name.');
    if (!phoneLooksValid(phone)) return void setError('Enter a 10 digit phone number.');
    if (!passwordLooksValid(password)) return void setError('Password must be at least 6 characters.');
    const { error: err } = await client.rpc('admin_create_rider', {
      p_phone: phone,
      p_name: name.trim(),
      p_password: password,
      p_vehicle_type: vehicle,
      p_vehicle_number: plate.trim() || null,
      p_town_id: townId,
    });
    if (fail(err)) return;
    setCreated({ phone: phone.replace(/\D/g, '').slice(-10), password });
    setName('');
    setPhone('');
    setPassword('');
    setPlate('');
    refresh();
  };

  const saveEdit = async (r: RiderRow) => {
    const { error: err } = await client.rpc('admin_update_rider', {
      p_partner_id: r.id,
      p_vehicle_type: editVehicle,
      p_vehicle_number: text.trim() || null,
    });
    if (fail(err)) return;
    setOpen(null);
    setMessage('Rider updated.');
    refresh();
  };

  const resetPassword = async (r: RiderRow) => {
    if (!passwordLooksValid(text)) return void setError('Password must be at least 6 characters.');
    const { error: err } = await client.rpc('admin_reset_password', { p_user_id: r.user_id, p_password: text });
    if (fail(err)) return;
    setCreated({ phone: (r.phone ?? '').replace(/\D/g, '').slice(-10), password: text });
    setOpen(null);
    setText('');
  };

  const setBlocked = async (r: RiderRow, blocked: boolean) => {
    if (blocked && !text.trim()) return void setError('Give a reason for blocking.');
    const { data: released, error: err } = await client.rpc('admin_set_rider_blocked', {
      p_partner_id: r.id,
      p_blocked: blocked,
      p_reason: blocked ? text.trim() : null,
    });
    if (fail(err)) return;
    setOpen(null);
    setText('');
    const n = typeof released === 'number' ? released : 0;
    setMessage(
      blocked
        ? `${r.name} is blocked.${n > 0 ? ` ${n} run(s) not yet started were taken back. Give those orders to another rider.` : ''}`
        : `${r.name} can get deliveries again.`,
    );
    refresh();
  };

  const remove = async (r: RiderRow) => {
    const ok = await confirmDialog({
      title: `Remove ${r.name}?`,
      message: 'They lose rider access. Runs not yet started are taken back. Past deliveries stay in the records.',
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!ok) return;
    const { error: err } = await client.rpc('admin_remove_rider', { p_partner_id: r.id });
    if (fail(err)) return;
    setMessage(`${r.name} removed.`);
    refresh();
  };

  const riders = ridersQuery.data ?? [];
  return (
    <section aria-label="Riders" className="space-y-3 text-xs">
      <Notice message={message} error={error ?? (ridersQuery.error ? 'Could not load riders.' : null)} />
      {created ? <CredentialsCard phone={created.phone} password={created.password} onClose={() => setCreated(null)} /> : null}

      <form onSubmit={(e) => void create(e)} className="space-y-2 rounded-2xl border border-line bg-white p-4">
        <h2 className="m-0 text-sm font-extrabold text-ink">Add a rider</h2>
        <p className="m-0 text-muted">Create the account here and give the rider the phone number and password. No sign up needed.</p>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Rider name" aria-label="Rider name" className={field} />
        <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="Phone number" aria-label="Rider phone" className={field} />
        <PasswordInput value={password} onChange={setPassword} label="Rider password" />
        <div className="grid grid-cols-2 gap-2">
          <select value={vehicle} onChange={(e) => setVehicle(e.target.value)} aria-label="Vehicle" className={field}>
            {VEHICLES.map((v) => <option key={v} value={v}>{v.replace('_', ' ')}</option>)}
          </select>
          <input value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="Vehicle number" aria-label="Vehicle number" className={field} />
        </div>
        <button type="submit" className={`rounded-xl px-4 py-2 font-bold ${BTN_SUBMIT}`}>Create rider</button>
      </form>

      {riders.length === 0 && !ridersQuery.isLoading ? <p className="m-0 font-bold text-muted">No riders yet.</p> : null}
      {riders.map((r) => (
        <div key={r.id} className="space-y-2 rounded-xl border border-line bg-white p-3">
          <div className="min-w-0">
            <p className={`m-0 truncate font-extrabold ${r.is_active ? 'text-ink' : 'text-muted line-through'}`}>{r.name}</p>
            <p className="m-0 text-[10px] text-muted">
              {r.phone ?? 'no phone'} · {r.vehicle_type.replace('_', ' ')}{r.vehicle_number ? ` ${r.vehicle_number}` : ''} · {r.open_runs} open
            </p>
            {r.blocked_reason ? <p className="m-0 text-[10px] font-bold text-error">Blocked: {r.blocked_reason}</p> : null}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => { setOpen({ id: r.id, mode: 'edit' }); setEditVehicle(r.vehicle_type); setText(r.vehicle_number ?? ''); }} className={`rounded-lg px-2.5 py-1 font-bold ${BTN_SECONDARY}`}>Edit</button>
            <button type="button" onClick={() => { setOpen({ id: r.id, mode: 'password' }); setText(''); }} className={`rounded-lg px-2.5 py-1 font-bold ${BTN_SECONDARY}`}>Reset password</button>
            {r.is_active ? (
              <button type="button" onClick={() => { setOpen({ id: r.id, mode: 'block' }); setText(''); }} className="rounded-lg border border-warn-ink/35 bg-warn-bg px-2.5 py-1 font-bold text-warn-ink">Block</button>
            ) : (
              <button type="button" onClick={() => void setBlocked(r, false)} className={`rounded-lg px-2.5 py-1 font-bold ${BTN_SECONDARY}`}>Unblock</button>
            )}
            <button type="button" onClick={() => void remove(r)} className={`rounded-lg px-2.5 py-1 font-bold ${BTN_DANGER}`}>Remove</button>
          </div>
          {open?.id === r.id ? (
            <div className="space-y-1.5 rounded-lg bg-tint p-2.5">
              {open.mode === 'edit' ? (
                <>
                  <select value={editVehicle} onChange={(e) => setEditVehicle(e.target.value)} aria-label="Vehicle" className={field}>
                    {VEHICLES.map((v) => <option key={v} value={v}>{v.replace('_', ' ')}</option>)}
                  </select>
                  <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Vehicle number" aria-label="Vehicle number" className={field} />
                </>
              ) : open.mode === 'password' ? (
                <PasswordInput value={text} onChange={setText} label="New password" />
              ) : (
                <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Reason for blocking" aria-label="Block reason" className={field} />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void (open.mode === 'edit' ? saveEdit(r) : open.mode === 'password' ? resetPassword(r) : setBlocked(r, true))}
                  className={`rounded-lg px-3 py-1.5 font-bold ${BTN_SUBMIT}`}
                >
                  {open.mode === 'edit' ? 'Save' : open.mode === 'password' ? 'Set password' : 'Block rider'}
                </button>
                <button type="button" onClick={() => setOpen(null)} className={`rounded-lg px-3 py-1.5 font-bold ${BTN_CANCEL}`}>Cancel</button>
              </div>
            </div>
          ) : null}
        </div>
      ))}
    </section>
  );
}
