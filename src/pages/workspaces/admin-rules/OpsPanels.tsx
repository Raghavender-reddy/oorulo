import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { formatPaiseToInr } from '@/shared/lib/format';
import { getSupabaseClient } from '@/shared/lib/supabase';
import {
  cashTotals,
  checkRefund,
  rpcProblem,
  rupeesToPaise,
  todayIst,
  type CashRow,
  type TicketRow,
} from './ops';

function Notice({ message, error }: { readonly message: string | null; readonly error: string | null }) {
  return (
    <>
      {message ? <p role="status" className="m-0 rounded-xl border border-success/40 bg-success-bg px-3 py-2 text-xs font-bold text-success">{message}</p> : null}
      {error ? <p role="alert" className="m-0 rounded-xl border border-error/40 bg-error-bg px-3 py-2 text-xs font-bold text-error">{error}</p> : null}
    </>
  );
}

/** Cash collected per rider for a day, and what was handed in. */
export function MoneyPanel() {
  const client = getSupabaseClient();
  const queryClient = useQueryClient();
  const [date, setDate] = useState(todayIst());
  const [handed, setHanded] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cashQuery = useQuery({
    queryKey: ['admin-cash', date],
    queryFn: async () => {
      const { data, error: err } = await client.rpc('admin_rider_cash', { p_date: date });
      if (err) throw err;
      return (data ?? []) as CashRow[];
    },
  });

  const settle = async (r: CashRow) => {
    const paise = rupeesToPaise(handed[r.partner_id] ?? String(r.expected_paise / 100));
    if (paise === null) {
      setError('Enter the cash handed over.');
      return;
    }
    const { data, error: err } = await client.rpc('admin_settle_rider_cash', {
      p_partner_id: r.partner_id,
      p_date: date,
      p_handed_over_paise: paise,
      p_notes: null,
    });
    if (err) {
      setError(rpcProblem(err));
      return;
    }
    setError(null);
    setMessage(data === 'SETTLED' ? `${r.name} is settled.` : `${r.name} is short. The shortfall stays open.`);
    void queryClient.invalidateQueries({ queryKey: ['admin-cash'] });
  };

  const rows = cashQuery.data ?? [];
  const totals = cashTotals(rows);
  return (
    <section aria-label="Money" className="space-y-3 text-xs">
      <Notice message={message} error={error ?? (cashQuery.error ? 'Could not load cash.' : null)} />
      <label className="block font-bold text-ink">
        Day
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 w-full rounded-xl border border-line px-3 py-2" />
      </label>
      <div className="grid grid-cols-3 gap-2">
        {([['Collected', totals.expected], ['Handed in', totals.handed], ['Still open', totals.open]] as const).map(([label, v]) => (
          <div key={label} className="rounded-xl border border-line bg-white p-2.5">
            <p className="m-0 text-[10px] font-bold text-muted">{label}</p>
            <p className="m-0 text-sm font-extrabold text-ink">{formatPaiseToInr(v)}</p>
          </div>
        ))}
      </div>
      {rows.length === 0 && !cashQuery.isLoading ? <p className="m-0 font-bold text-muted">No cash recorded for this day.</p> : null}
      {rows.map((r) => (
        <div key={r.partner_id} className="space-y-2 rounded-xl border border-line bg-white p-3">
          <div className="flex items-center justify-between">
            <p className="m-0 font-extrabold text-ink">{r.name}</p>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${r.status === 'SETTLED' ? 'bg-success-bg text-success' : r.status === 'SHORTFALL_OPEN' ? 'bg-error-bg text-error' : 'bg-warn-bg text-warn-ink'}`}>
              {r.status === 'SETTLED' ? 'Settled' : r.status === 'SHORTFALL_OPEN' ? 'Short' : 'Pending'}
            </span>
          </div>
          <p className="m-0 text-muted">
            Collected {formatPaiseToInr(r.expected_paise)} · handed in {formatPaiseToInr(r.handed_over_paise)}
          </p>
          {r.status !== 'SETTLED' ? (
            <div className="flex gap-2">
              <input
                inputMode="decimal"
                aria-label={`Cash handed in by ${r.name}`}
                value={handed[r.partner_id] ?? String(r.expected_paise / 100)}
                onChange={(e) => setHanded((h) => ({ ...h, [r.partner_id]: e.target.value }))}
                className="w-28 rounded-lg border border-line px-2.5 py-1.5"
              />
              <button type="button" onClick={() => void settle(r)} className="rounded-lg bg-cta px-3 py-1.5 font-bold text-white">Save</button>
            </div>
          ) : null}
        </div>
      ))}
    </section>
  );
}

/** A customer's reported problems: close with a note, and a refund if approved. */
export function IssuesPanel() {
  const client = getSupabaseClient();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [refund, setRefund] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ticketsQuery = useQuery({
    queryKey: ['admin-tickets'],
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error: err } = await client.rpc('admin_support_tickets', { p_open_only: true });
      if (err) throw err;
      return (data ?? []) as TicketRow[];
    },
  });

  const resolve = async (t: TicketRow) => {
    if (!note.trim()) {
      setError('Write a short note for the customer.');
      return;
    }
    const check = checkRefund(refund, t.order_total_paise);
    if (!check.ok) {
      setError(check.message);
      return;
    }
    const { error: err } = await client.rpc('admin_resolve_ticket', {
      p_ticket_id: t.ticket_id,
      p_note: note.trim(),
      p_refund_paise: check.paise,
    });
    if (err) {
      setError(rpcProblem(err));
      return;
    }
    setError(null);
    setOpen(null);
    setNote('');
    setRefund('');
    setMessage(check.paise ? `Problem closed. Refund of ${formatPaiseToInr(check.paise)} approved.` : 'Problem closed.');
    void queryClient.invalidateQueries({ queryKey: ['admin-tickets'] });
  };

  const tickets = ticketsQuery.data ?? [];
  return (
    <section aria-label="Problems" className="space-y-3 text-xs">
      <Notice message={message} error={error ?? (ticketsQuery.error ? 'Could not load problems.' : null)} />
      {tickets.length === 0 && !ticketsQuery.isLoading ? <p className="m-0 font-bold text-muted">No open problems.</p> : null}
      {tickets.map((t) => (
        <div key={t.ticket_id} className="space-y-2 rounded-xl border border-line bg-white p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="m-0 font-extrabold text-ink">{t.subject}</p>
            <span className="rounded-full bg-tint px-2 py-0.5 text-[10px] font-bold text-brand">{t.priority}</span>
          </div>
          <p className="m-0 text-muted">
            {t.customer_name ?? 'Customer'} · {t.category.replace(/_/g, ' ').toLowerCase()}
            {t.order_number ? ` · ${t.order_number}` : ''}
            {t.order_total_paise !== null ? ` · ${formatPaiseToInr(t.order_total_paise)}${t.order_paid ? ' paid' : ' unpaid'}` : ''}
          </p>
          {t.first_message ? <p className="m-0 text-ink">{t.first_message}</p> : null}
          {open === t.ticket_id ? (
            <div role="dialog" aria-label="Close problem" className="space-y-1.5 rounded-lg bg-tint p-2.5">
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Note for the customer" aria-label="Note for the customer" className="w-full rounded-lg border border-line bg-white px-3 py-2" />
              {t.order_id ? (
                <input inputMode="decimal" value={refund} onChange={(e) => setRefund(e.target.value)} placeholder="Refund in Rs (optional)" aria-label="Refund amount" className="w-full rounded-lg border border-line bg-white px-3 py-2" />
              ) : null}
              <div className="flex gap-2">
                <button type="button" onClick={() => void resolve(t)} className="rounded-lg bg-cta px-3 py-1.5 font-bold text-white">Close problem</button>
                <button type="button" onClick={() => setOpen(null)} className="rounded-lg bg-white px-3 py-1.5 font-bold text-ink">Cancel</button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => { setOpen(t.ticket_id); setNote(''); setRefund(''); }} className="rounded-lg bg-tint px-3 py-1.5 font-bold text-brand">
              Handle
            </button>
          )}
        </div>
      ))}
    </section>
  );
}
