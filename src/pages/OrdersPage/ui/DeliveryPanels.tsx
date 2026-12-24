import { AlertTriangle, CheckCircle2, Phone, Star, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Order } from '@/entities/order';
import { formatPaiseToInr } from '@/shared/lib/format';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import {
  doorPayState,
  ISSUE_KINDS,
  type IssueKind,
  type PaymentRow,
  telHref,
} from '../model/delivery';

export interface RiderInfo {
  readonly rider_name: string | null;
  readonly rider_phone: string | null;
  readonly vehicle_type: string | null;
  readonly vehicle_number: string | null;
  readonly last_lat: number | null;
  readonly last_lng: number | null;
  readonly last_seen_at: string | null;
}

/** Rider name and call button. Nothing is shown until a rider is assigned. */
export function RiderBar({ rider }: { readonly rider: RiderInfo | null }) {
  if (!rider || !rider.rider_name) return null;
  const href = telHref(rider.rider_phone);
  return (
    <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-white p-3">
      <div className="min-w-0">
        <p className="truncate text-[13px] font-extrabold text-ink">{rider.rider_name}</p>
        <p className="truncate text-[11px] text-muted">
          Your delivery partner
          {rider.vehicle_number ? ` · ${rider.vehicle_number}` : ''}
        </p>
      </div>
      {href ? (
        <a
          href={href}
          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-brand px-3 text-[11px] font-extrabold text-white"
        >
          <Phone className="h-3.5 w-3.5" aria-hidden="true" />
          Call
        </a>
      ) : null}
    </div>
  );
}

/** Pay the rider at the door: cash, or UPI with a way back to cash if it fails. */
export function PayAtDoorPanel({
  order,
  onChanged,
}: {
  readonly order: Order;
  readonly onChanged?: () => void;
}) {
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (order.status !== 'OUT_FOR_DELIVERY' || !isSupabaseConfigured()) return;
    let alive = true;
    const load = async () => {
      const { data } = await getSupabaseClient()
        .from('payment_transactions')
        .select('method, status, created_at')
        .eq('order_id', order.id);
      if (alive) setPayments((data ?? []) as PaymentRow[]);
    };
    void load();
    const t = window.setInterval(() => void load(), 15_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [order.id, order.status, order.payment_method]);

  const state = doorPayState(order, payments);
  if (state === 'hidden') return null;

  const amount = formatPaiseToInr(order.total_paise);

  const switchToCash = async () => {
    setBusy(true);
    setError(null);
    const { error: rpcError } = await getSupabaseClient().rpc('switch_order_payment_to_cash', {
      p_order_id: order.id,
    });
    setBusy(false);
    if (rpcError) {
      setError('Could not switch to cash. Please tell the rider.');
      return;
    }
    onChanged?.();
  };

  return (
    <section
      className={`rounded-2xl border p-3 ${
        state === 'upi_failed' ? 'border-error/30 bg-error-bg' : 'border-line bg-tint'
      }`}
      aria-label="Pay at the door"
    >
      <div className="flex items-start gap-2.5">
        {state === 'upi_failed' ? (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-error" aria-hidden="true" />
        ) : (
          <Wallet className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
        )}
        <div className="min-w-0">
          {state === 'cash' ? (
            <>
              <p className="m-0 text-[13px] font-extrabold text-ink">Pay {amount} in cash</p>
              <p className="m-0 mt-0.5 text-[11px] text-muted">
                Give the amount to the rider when the order arrives.
              </p>
            </>
          ) : null}
          {state === 'upi' ? (
            <>
              <p className="m-0 text-[13px] font-extrabold text-ink">Pay {amount} by UPI at the door</p>
              <p className="m-0 mt-0.5 text-[11px] text-muted">
                Pay the rider on their UPI. The rider confirms in their app and this screen updates.
              </p>
            </>
          ) : null}
          {state === 'upi_failed' ? (
            <>
              <p className="m-0 text-[13px] font-extrabold text-error">UPI payment did not go through</p>
              <p className="m-0 mt-0.5 text-[11px] text-muted">
                You can try UPI again with the rider, or pay {amount} in cash.
              </p>
            </>
          ) : null}
        </div>
      </div>
      {state !== 'cash' ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void switchToCash()}
          className="mt-2.5 h-10 w-full rounded-xl border border-line bg-white text-xs font-extrabold text-ink disabled:opacity-60"
        >
          {busy ? 'Switching…' : 'Pay cash instead'}
        </button>
      ) : null}
      {error ? (
        <p role="alert" className="m-0 mt-2 text-[11px] font-bold text-error">
          {error}
        </p>
      ) : null}
    </section>
  );
}

/** Delivered: the bill, a rating prompt and a way to report a problem. */
export function DeliveredPanel({
  order,
  onRate,
  existingRating,
}: {
  readonly order: Order;
  readonly onRate?: () => void;
  readonly existingRating?: number | null;
}) {
  const [issueOpen, setIssueOpen] = useState(false);
  const [kind, setKind] = useState<IssueKind>('MISSING_ITEM');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ticket, setTicket] = useState<string | null>(null);

  const submit = async () => {
    if (note.trim().length < 3) {
      setError('Tell us what went wrong.');
      return;
    }
    setBusy(true);
    setError(null);
    const { data, error: rpcError } = await getSupabaseClient().rpc('report_order_issue', {
      p_order_id: order.id,
      p_kind: kind,
      p_note: note.trim(),
    });
    setBusy(false);
    if (rpcError) {
      setError('Could not send this. Please try again.');
      return;
    }
    setTicket(typeof data === 'string' ? data : '');
    setIssueOpen(false);
    setNote('');
  };

  return (
    <section className="space-y-3 rounded-2xl border border-line bg-white p-3.5" aria-label="Delivered">
      <div className="flex items-center gap-2">
        <CheckCircle2 className="h-5 w-5 text-brand" aria-hidden="true" />
        <p className="m-0 text-sm font-extrabold text-ink">Delivered</p>
      </div>

      <dl className="m-0 space-y-1 text-xs text-ink">
        <div className="flex justify-between">
          <dt className="text-muted">Items</dt>
          <dd className="m-0 font-bold">{formatPaiseToInr(order.subtotal_paise)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted">Delivery</dt>
          <dd className="m-0 font-bold">{formatPaiseToInr(order.delivery_fee_paise)}</dd>
        </div>
        <div className="flex justify-between border-t border-line pt-1">
          <dt className="font-extrabold">Total paid</dt>
          <dd className="m-0 font-extrabold">{formatPaiseToInr(order.total_paise)}</dd>
        </div>
        <div className="flex justify-between text-[11px] text-muted">
          <dt>Paid by</dt>
          <dd className="m-0">{order.payment_method === 'COD' ? 'Cash' : 'UPI'} at the door</dd>
        </div>
      </dl>

      {ticket !== null ? (
        <p className="m-0 rounded-xl bg-tint px-3 py-2 text-[11px] font-bold text-brand">
          We got your report{ticket ? ` (${ticket})` : ''}. Our team will contact you soon.
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-2">
        {onRate ? (
          <button
            type="button"
            onClick={onRate}
            className="inline-flex h-10 items-center justify-center gap-1 rounded-xl bg-gold text-xs font-extrabold text-ink"
          >
            <Star
              className={`h-3.5 w-3.5 ${existingRating ? 'fill-ink text-ink' : ''}`}
              aria-hidden="true"
            />
            {existingRating ? `Rated ${existingRating}/5` : 'Rate delivery'}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setIssueOpen(true)}
          className="inline-flex h-10 items-center justify-center rounded-xl border border-line text-xs font-extrabold text-ink"
        >
          Report a problem
        </button>
      </div>

      {issueOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Report a problem"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/55 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5">
            <h3 className="m-0 text-base font-extrabold text-ink">What went wrong?</h3>
            <div className="mt-3 space-y-2">
              {ISSUE_KINDS.map((k) => (
                <button
                  key={k.value}
                  type="button"
                  onClick={() => setKind(k.value)}
                  className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-xs font-extrabold ${
                    kind === k.value ? 'border-brand bg-tint text-brand' : 'border-line bg-white text-ink'
                  }`}
                >
                  {k.label}
                </button>
              ))}
            </div>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              aria-label="Describe the problem"
              placeholder="Which item, and what happened?"
              className="mt-3 w-full rounded-xl border border-line p-3 text-xs text-ink"
            />
            {error ? (
              <p role="alert" className="m-0 mt-1 text-[11px] font-bold text-error">
                {error}
              </p>
            ) : null}
            <div className="mt-3 space-y-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void submit()}
                className="h-11 w-full rounded-xl bg-brand text-xs font-extrabold text-white disabled:opacity-60"
              >
                {busy ? 'Sending…' : 'Send report'}
              </button>
              <button
                type="button"
                onClick={() => setIssueOpen(false)}
                className="h-11 w-full rounded-xl border border-line text-xs font-extrabold text-ink"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
