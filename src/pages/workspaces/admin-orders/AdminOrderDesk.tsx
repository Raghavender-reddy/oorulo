import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useAuth } from '@/features/auth';
import { formatPaiseToInr } from '@/shared/lib/format';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { FeedbackBanner } from '@/shared/ui/FeedbackBanner';
import { BTN_ACTION_GOLD, toggleStatusButtonClass } from '@/shared/ui/buttonStyles';
import { CardListSkeleton } from '@/shared/ui/Skeleton';
import {
  allPacked,
  canReject,
  DESK_TABS,
  deskTabOf,
  liveItems,
  nextStep,
  REJECT_REASONS,
  type DeskItem,
  type DeskTab,
} from './orderDesk';

interface DeskOrder {
  readonly id: string;
  readonly order_number: string;
  readonly status: string;
  readonly payment_method: string;
  readonly payment_status: string;
  readonly total_paise: number;
  readonly created_at: string;
  readonly delivery_address: string;
  readonly buyer_phone: string;
  readonly items: DeskItem[];
}

interface Counts {
  readonly new_orders: number;
  readonly packing: number;
  readonly out_for_delivery: number;
  readonly open_alerts: number;
}

interface Rider {
  readonly id: string;
  readonly name: string | null;
  readonly phone: string | null;
  readonly is_available: boolean;
  readonly open_runs: number;
}

const STATUS_LABEL: Record<string, string> = {
  PENDING: 'New',
  CONFIRMED: 'Confirmed',
  PREPARING: 'Packing',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

/** Order desk: new, packing, rider, alerts. Replaces the old one-line order list. */
export function AdminOrderDesk() {
  const { user } = useAuth();
  const client = getSupabaseClient();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<DeskTab>('new');
  const [openId, setOpenId] = useState<string | null>(null);
  const [ticked, setTicked] = useState<Record<string, Set<string>>>({});
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState<string>(REJECT_REASONS[0]);
  const [assigning, setAssigning] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const ordersQuery = useQuery({
    queryKey: ['admin-desk', 'orders'],
    enabled: user !== null,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await client
        .from('orders')
        .select(
          'id, order_number, status, payment_method, payment_status, total_paise, created_at, delivery_address, buyer_phone, items:order_items(id, title_snapshot, qty, line_total_paise, is_removed)',
        )
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return ((data ?? []) as unknown as DeskOrder[]).map((o) => ({ ...o, items: o.items ?? [] }));
    },
  });

  const countsQuery = useQuery({
    queryKey: ['admin-desk', 'counts'],
    enabled: user !== null,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await client.rpc('admin_order_counts');
      if (error) return null;
      const row = Array.isArray(data) ? data[0] : data;
      return (row ?? null) as Counts | null;
    },
  });

  const ridersQuery = useQuery({
    queryKey: ['admin-desk', 'riders'],
    enabled: assigning !== null,
    queryFn: async () => {
      const { data, error } = await client.rpc('admin_list_riders');
      if (error) throw error;
      return (data ?? []) as Rider[];
    },
  });

  const autoQuery = useQuery({
    queryKey: ['admin-desk', 'auto-assign'],
    enabled: user !== null,
    queryFn: async () => {
      const { data } = await client
        .from('platform_settings')
        .select('value')
        .eq('key', 'auto_assign_riders')
        .maybeSingle();
      const v = (data as { value?: unknown } | null)?.value;
      return v === true || v === 'true';
    },
  });

  // New orders and status changes show up without a refresh.
  useEffect(() => {
    const channel = client
      .channel('admin-order-desk')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        void queryClient.invalidateQueries({ queryKey: ['admin-desk'] });
      })
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [client, queryClient]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-desk'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'orders'] });
  };

  const move = async (orderId: string, to: string, reason: string) => {
    setBusy(true);
    const { error } = await client.rpc('transition_order_status', {
      p_order_id: orderId,
      p_to_status: to,
      p_reason: reason,
    });
    setBusy(false);
    if (error) {
      setFeedback(error.message);
      return false;
    }
    refresh();
    return true;
  };

  const reject = async (orderId: string) => {
    if (await move(orderId, 'CANCELLED', `Rejected: ${rejectReason}`)) {
      setRejecting(null);
      setFeedback('Order rejected. The customer is told.');
    }
  };

  const markMissing = async (orderId: string, itemId: string) => {
    setBusy(true);
    const { data, error } = await client.rpc('mark_item_missing', {
      p_order_id: orderId,
      p_item_id: itemId,
      p_note: null,
    });
    setBusy(false);
    if (error) {
      setFeedback(error.message);
      return;
    }
    setFeedback(data === false ? 'That item was already removed.' : 'Item marked missing. The customer is told.');
    refresh();
  };

  const assign = async (orderId: string, riderId: string) => {
    setBusy(true);
    const { error } = await client.rpc('admin_assign_rider', {
      p_order_id: orderId,
      p_partner_id: riderId,
    });
    if (error) {
      setBusy(false);
      setFeedback(error.message);
      return;
    }
    // The order is on its way once a rider holds it.
    const { error: statusErr } = await client.rpc('transition_order_status', {
      p_order_id: orderId,
      p_to_status: 'OUT_FOR_DELIVERY',
      p_reason: 'Rider assigned from the order desk',
    });
    setBusy(false);
    setAssigning(null);
    setFeedback(statusErr ? `Rider assigned, but status update failed: ${statusErr.message}` : 'Rider assigned.');
    refresh();
  };

  const setAuto = async (next: boolean) => {
    if (!user) return;
    const { error } = await client
      .from('platform_settings')
      .upsert({ key: 'auto_assign_riders', value: next, updated_by: user.id });
    setFeedback(error ? error.message : next ? 'Riders are assigned automatically.' : 'Riders are assigned by hand.');
    void queryClient.invalidateQueries({ queryKey: ['admin-desk', 'auto-assign'] });
  };

  const autoAssignNow = async () => {
    const { data, error } = await client.rpc('auto_assign_ready_legs', { p_town_id: null });
    setFeedback(error ? error.message : `${String(data ?? 0)} deliveries assigned.`);
    refresh();
  };

  const orders = ordersQuery.data ?? [];
  const shown = orders.filter((o) => deskTabOf(o.status) === tab);
  const open = openId ? orders.find((o) => o.id === openId) ?? null : null;
  const counts = countsQuery.data;

  const toggleTick = (orderId: string, itemId: string) => {
    setTicked((prev) => {
      const set = new Set(prev[orderId] ?? []);
      if (set.has(itemId)) set.delete(itemId);
      else set.add(itemId);
      return { ...prev, [orderId]: set };
    });
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-4 gap-2 text-center" aria-label="Today at a glance">
        {[
          ['New', counts?.new_orders],
          ['Packing', counts?.packing],
          ['Out', counts?.out_for_delivery],
          ['Alerts', counts?.open_alerts],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-2xl border border-line bg-white py-2.5">
            <p className="m-0 text-lg font-extrabold text-ink">{value ?? '–'}</p>
            <p className="m-0 text-[10px] font-bold text-muted">{label}</p>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-white p-3 text-xs">
        <div className="min-w-0">
          <p className="m-0 font-extrabold text-ink">Assign riders automatically</p>
          <p className="m-0 text-[11px] text-muted">
            {autoQuery.data ? 'On: the free rider with the fewest runs gets it.' : 'Off: you pick the rider by hand.'}
          </p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          {autoQuery.data ? (
            <button
              type="button"
              onClick={() => void autoAssignNow()}
              className={`rounded-lg px-2.5 py-1.5 text-[11px] transition ${BTN_ACTION_GOLD}`}
            >
              Assign now
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void setAuto(!autoQuery.data)}
            className={`rounded-lg px-2.5 py-1.5 text-[11px] transition ${toggleStatusButtonClass(
              !autoQuery.data,
            )}`}
          >
            {autoQuery.data ? 'Turn off' : 'Turn on'}
          </button>
        </div>
      </div>

      <FeedbackBanner message={feedback} sticky onDismiss={() => setFeedback(null)} />

      <div role="tablist" className="flex gap-2">
        {DESK_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              setTab(t.id);
              setOpenId(null);
            }}
            className={`h-9 rounded-full border px-4 text-xs font-extrabold ${
              tab === t.id ? 'border-brand bg-brand text-white' : 'border-line bg-white text-ink'
            }`}
          >
            {t.label} ({orders.filter((o) => deskTabOf(o.status) === t.id).length})
          </button>
        ))}
      </div>

      {openId && !open && !ordersQuery.isLoading ? (
        <div className="rounded-2xl border border-line bg-white p-5 text-center text-xs">
          <p className="m-0 font-extrabold text-ink">This order is no longer here</p>
          <p className="m-0 mt-1 text-muted">It may have been removed or moved. Go back to the list.</p>
          <button
            type="button"
            onClick={() => setOpenId(null)}
            className="mt-3 h-10 rounded-xl bg-brand px-4 text-xs font-extrabold text-white"
          >
            Back to orders
          </button>
        </div>
      ) : null}

      {ordersQuery.isLoading ? <CardListSkeleton label="Loading orders…" count={3} compact /> : null}

      {!ordersQuery.isLoading && shown.length === 0 && !openId ? (
        <div className="rounded-2xl border border-line bg-white p-6 text-center text-xs text-muted">
          {tab === 'new' ? 'No new orders right now.' : tab === 'active' ? 'Nothing in progress.' : 'No finished orders yet.'}
        </div>
      ) : null}

      {shown.map((o) => {
        const isOpen = openId === o.id;
        const live = liveItems(o.items);
        const set = ticked[o.id] ?? new Set<string>();
        const step = nextStep(o.status);
        const packed = allPacked(o.items, set);
        return (
          <article key={o.id} className="space-y-2.5 rounded-2xl border border-line bg-white p-3.5 text-xs">
            <button
              type="button"
              onClick={() => setOpenId(isOpen ? null : o.id)}
              className="flex w-full items-start justify-between gap-2 text-left"
            >
              <div>
                <p className="m-0 font-extrabold text-ink">
                  #{o.order_number} · {formatPaiseToInr(o.total_paise)}
                </p>
                <p className="m-0 text-[11px] text-muted">
                  {o.payment_method === 'COD' ? 'Cash' : 'UPI'} at the door ({o.payment_status}) ·{' '}
                  {new Date(o.created_at).toLocaleString('en-IN')}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-tint px-2.5 py-0.5 text-[10px] font-bold text-brand">
                {STATUS_LABEL[o.status] ?? o.status}
              </span>
            </button>

            {isOpen ? (
              <>
                <p className="m-0 text-[11px] text-muted">
                  {o.delivery_address} · {o.buyer_phone}
                </p>
                {o.items.length === 0 ? (
                  <p className="m-0 rounded-lg bg-warn-bg px-2.5 py-2 text-[11px] font-bold text-warn-ink">
                    Order items could not be loaded. Refresh or check order_items permissions.
                  </p>
                ) : null}
                <ul className="m-0 list-none space-y-1.5 p-0">
                  {o.items.map((i) => {
                    const gone = Boolean(i.is_removed);
                    return (
                      <li key={i.id} className="flex items-center justify-between gap-2">
                        <label className="flex min-w-0 flex-1 items-center gap-2">
                          {o.status === 'PREPARING' && !gone ? (
                            <input
                              type="checkbox"
                              checked={set.has(i.id)}
                              onChange={() => toggleTick(o.id, i.id)}
                              aria-label={`Packed: ${i.title_snapshot}`}
                            />
                          ) : null}
                          <span className={`truncate ${gone ? 'text-muted line-through' : 'text-ink'}`}>
                            {i.title_snapshot} × {i.qty}
                          </span>
                        </label>
                        <span className="shrink-0 font-bold">{formatPaiseToInr(i.line_total_paise)}</span>
                        {!gone && (o.status === 'CONFIRMED' || o.status === 'PREPARING') ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void markMissing(o.id, i.id)}
                            className="shrink-0 rounded-lg bg-error-bg px-2 py-1 text-[10px] font-bold text-error"
                          >
                            Missing
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
                {live.length === 0 && o.items.length > 0 ? (
                  <p className="m-0 text-[11px] font-bold text-error">Every item is missing. Reject this order.</p>
                ) : null}
              </>
            ) : null}

            {isOpen ? (
              <div className="flex flex-wrap gap-1.5">
                {step === 'confirm' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void move(o.id, 'CONFIRMED', 'Confirmed from the order desk')}
                    className="rounded-lg bg-cta px-3 py-1.5 text-[11px] font-bold text-white"
                  >
                    Accept order
                  </button>
                ) : null}
                {step === 'pack' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void move(o.id, 'PREPARING', 'Packing started from the order desk')}
                    className="rounded-lg bg-brand px-3 py-1.5 text-[11px] font-bold text-white"
                  >
                    Start packing
                  </button>
                ) : null}
                {step === 'assign' ? (
                  <button
                    type="button"
                    disabled={busy || !packed}
                    onClick={() => setAssigning(o.id)}
                    className="rounded-lg bg-brand px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
                  >
                    {packed ? 'Assign rider' : 'Tick every item to assign'}
                  </button>
                ) : null}
                {o.status === 'OUT_FOR_DELIVERY' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void move(o.id, 'DELIVERED', 'Marked delivered from the order desk')}
                    className="rounded-lg bg-cta px-3 py-1.5 text-[11px] font-bold text-white"
                  >
                    Mark delivered
                  </button>
                ) : null}
                {canReject(o.status) || o.status === 'OUT_FOR_DELIVERY' ? (
                  <button
                    type="button"
                    onClick={() => setRejecting(o.id)}
                    className="rounded-lg bg-error-bg px-3 py-1.5 text-[11px] font-bold text-error"
                  >
                    {o.status === 'OUT_FOR_DELIVERY' ? 'Cancel order' : 'Reject'}
                  </button>
                ) : null}
              </div>
            ) : null}

            {rejecting === o.id ? (
              <div role="dialog" aria-label="Reject order" className="space-y-2 rounded-xl border border-error/30 bg-error-bg p-3">
                <p className="m-0 font-extrabold text-ink">Why are you rejecting?</p>
                {REJECT_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRejectReason(r)}
                    className={`block w-full rounded-lg border px-3 py-2 text-left text-[11px] font-bold ${
                      rejectReason === r ? 'border-error bg-white text-error' : 'border-line bg-white text-ink'
                    }`}
                  >
                    {r}
                  </button>
                ))}
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void reject(o.id)}
                    className="rounded-lg bg-error px-3 py-1.5 text-[11px] font-bold text-white"
                  >
                    Reject order
                  </button>
                  <button
                    type="button"
                    onClick={() => setRejecting(null)}
                    className="rounded-lg bg-white px-3 py-1.5 text-[11px] font-bold text-ink"
                  >
                    Keep order
                  </button>
                </div>
              </div>
            ) : null}

            {assigning === o.id ? (
              <div role="dialog" aria-label="Pick a rider" className="space-y-1.5 rounded-xl border border-line bg-tint p-3">
                <p className="m-0 font-extrabold text-ink">Pick a rider</p>
                {ridersQuery.isLoading ? <p className="m-0 text-muted">Loading riders…</p> : null}
                {ridersQuery.data && ridersQuery.data.filter((r) => r.is_available).length === 0 ? (
                  <p className="m-0 text-[11px] font-bold text-error">
                    No rider is free right now. Wait for one to finish, or call a rider and ask them to go online.
                  </p>
                ) : null}
                {(ridersQuery.data ?? []).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    disabled={busy || !r.is_available}
                    onClick={() => void assign(o.id, r.id)}
                    className="flex w-full items-center justify-between rounded-lg border border-line bg-white px-3 py-2 text-left text-[11px] font-bold text-ink disabled:opacity-50"
                  >
                    <span>
                      {r.name ?? 'Rider'}
                      <span className="block font-medium text-muted">
                        {r.is_available ? 'Free' : 'Busy'} · {r.open_runs} open
                      </span>
                    </span>
                    <span className="text-brand">Assign</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setAssigning(null)}
                  className="text-[11px] font-bold text-muted"
                >
                  Cancel
                </button>
              </div>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
