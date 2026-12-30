import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { telHref } from '@/pages/OrdersPage/model/delivery';
import { formatPaiseToInr } from '@/shared/lib/format';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { FeedbackBanner } from '@/shared/ui/FeedbackBanner';
import {
  mapsLink,
  NO_SHOW_REASONS,
  rupeesToPaise,
  stageOf,
  uniqueOrders,
  type RiderTask,
} from './riderDesk';

/** The rider's own list: pick up at the hub, drop at the door, take payment, or report no-show. */
export function RiderTaskDesk() {
  const client = getSupabaseClient();
  const queryClient = useQueryClient();
  const [method, setMethod] = useState<'COD_CASH' | 'UPI_DOOR'>('COD_CASH');
  const [amount, setAmount] = useState<Record<string, string>>({});
  const [utrNote, setUtrNote] = useState<Record<string, string>>({});
  const [noShowFor, setNoShowFor] = useState<string | null>(null);
  const [reason, setReason] = useState<string>(NO_SHOW_REASONS[0]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const tasksQuery = useQuery({
    queryKey: ['rider-tasks'],
    refetchInterval: 15_000,
    queryFn: async () => {
      const { data, error } = await client.rpc('rider_tasks');
      if (error) throw error;
      return (data ?? []) as RiderTask[];
    },
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['rider-tasks'] });
    void queryClient.invalidateQueries({ queryKey: ['delivery-ws', 'runs'] });
  };

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) => {
    setBusy(true);
    const { error } = await fn();
    setBusy(false);
    setMessage(error ? error.message : ok);
    if (!error) refresh();
    return !error;
  };

  const tasks = uniqueOrders(tasksQuery.data ?? []);

  return (
    <section aria-label="My tasks" className="space-y-2.5">
      <FeedbackBanner message={message} onDismiss={() => setMessage(null)} />
      {tasks.length === 0 ? (
        <p className="m-0 rounded-2xl border border-line bg-white p-4 text-center text-xs font-bold text-muted">
          No tasks right now. New ones show up here.
        </p>
      ) : null}
      {tasks.map((t) => {
        const stage = stageOf(t.run_status);
        const tel = telHref(t.customer_phone);
        const typed = amount[t.order_id] ?? String(t.total_paise / 100);
        return (
          <article key={t.order_id} className="space-y-2 rounded-2xl border border-line bg-white p-3.5 text-xs">
            <p className="m-0 font-extrabold text-ink">
              Order #{t.order_number} · {formatPaiseToInr(t.total_paise)}
            </p>
            <p className="m-0 text-muted">{t.delivery_address}</p>
            <div className="flex flex-wrap gap-2">
              {tel ? (
                <a href={tel} className="rounded-lg bg-tint px-3 py-1.5 text-[11px] font-bold text-brand">
                  Call {t.customer_name ?? 'customer'}
                </a>
              ) : null}
              <a
                href={mapsLink(t.lat, t.lng, t.delivery_address)}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg bg-tint px-3 py-1.5 text-[11px] font-bold text-brand"
              >
                Open map
              </a>
            </div>

            {stage === 'pickup' ? (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => client.rpc('rider_picked_up', { p_run_id: t.run_id }),
                    'Picked up. Head to the customer.',
                  )
                }
                className="rounded-lg bg-brand px-3 py-1.5 text-[11px] font-bold text-white"
              >
                Picked up from hub
              </button>
            ) : (
              <div className="space-y-2 rounded-xl border border-line p-2.5">
                <p className="m-0 font-extrabold text-ink">Payment at the door</p>
                <div className="flex gap-2">
                  {(['COD_CASH', 'UPI_DOOR'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMethod(m)}
                      className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold ${
                        method === m ? 'border-brand bg-tint text-brand' : 'border-line text-ink'
                      }`}
                    >
                      {m === 'COD_CASH' ? 'Cash' : 'UPI shown'}
                    </button>
                  ))}
                </div>
                <label className="block font-bold text-ink">
                  Amount received (Rs)
                  <input
                    inputMode="decimal"
                    value={typed}
                    onChange={(e) => setAmount((a) => ({ ...a, [t.order_id]: e.target.value }))}
                    className="mt-1 block w-full rounded-lg border border-line px-2.5 py-1.5"
                  />
                </label>
                {method === 'UPI_DOOR' ? (
                  <label className="block font-bold text-ink">
                    UPI reference / last 4 digits of UTR
                    <input
                      type="text"
                      placeholder="e.g. 4821"
                      value={utrNote[t.order_id] ?? ''}
                      onChange={(e) => setUtrNote((n) => ({ ...n, [t.order_id]: e.target.value }))}
                      className="mt-1 block w-full rounded-lg border border-line px-2.5 py-1.5"
                    />
                  </label>
                ) : null}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const paise = rupeesToPaise(typed);
                    if (paise === null) {
                      setMessage('Enter the amount you received.');
                      return;
                    }
                    const note = (utrNote[t.order_id] ?? '').trim();
                    if (method === 'UPI_DOOR' && note.length < 4) {
                      setMessage('Enter the UPI reference / last 4 digits of the UTR.');
                      return;
                    }
                    void run(
                      () =>
                        client.rpc('rider_confirm_payment', {
                          p_order_id: t.order_id,
                          p_method: method,
                          p_amount_paise: paise,
                          p_note: note || null,
                        }),
                      'Payment saved. Order delivered.',
                    );
                  }}
                  className="rounded-lg bg-brand px-3 py-1.5 text-[11px] font-bold text-white"
                >
                  Payment received, mark delivered
                </button>
                <button
                  type="button"
                  onClick={() => setNoShowFor(t.order_id)}
                  className="ml-2 rounded-lg bg-error-bg px-3 py-1.5 text-[11px] font-bold text-error"
                >
                  Customer not reachable
                </button>
              </div>
            )}

            {noShowFor === t.order_id ? (
              <div role="dialog" aria-label="Customer not reachable" className="space-y-1.5 rounded-xl border border-error/30 bg-error-bg p-3">
                {NO_SHOW_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setReason(r)}
                    className={`block w-full rounded-lg border px-3 py-2 text-left text-[11px] font-bold ${
                      reason === r ? 'border-error bg-white text-error' : 'border-line bg-white text-ink'
                    }`}
                  >
                    {r}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => client.rpc('rider_report_no_show', { p_order_id: t.order_id, p_reason: reason }),
                      'Reported. Admin has been told.',
                    ).then((ok) => ok && setNoShowFor(null))
                  }
                  className="rounded-lg bg-error px-3 py-1.5 text-[11px] font-bold text-white"
                >
                  Report to admin
                </button>
              </div>
            ) : null}
          </article>
        );
      })}
    </section>
  );
}
