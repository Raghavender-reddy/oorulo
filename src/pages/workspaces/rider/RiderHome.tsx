import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, Navigation, Power, Truck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { FeedbackBanner } from '@/shared/ui/FeedbackBanner';
import { CardListSkeleton } from '@/shared/ui/Skeleton';
import { RiderTaskDesk } from './RiderTaskDesk';

interface StopRow {
  readonly id: string;
  readonly stop_sequence: number;
  readonly stop_type: 'PICKUP' | 'DROP';
  readonly label: string;
  readonly address: string;
  readonly status: 'PENDING' | 'ARRIVED' | 'COMPLETED' | 'SKIPPED';
}

interface RunRow {
  readonly id: string;
  readonly run_number: string;
  readonly status: string;
  readonly stops: readonly StopRow[];
}

type Method = 'COD_CASH' | 'UPI_DOOR' | 'PREPAID';

const METHOD_LABEL: Record<Method, string> = {
  COD_CASH: 'Cash',
  UPI_DOOR: 'UPI at door',
  PREPAID: 'Already paid',
};

function mapsLink(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

/** The simple screen a delivery partner sees: one job, one next step, one button. */
export function RiderHome({ userId }: { readonly userId: string }) {
  const client = getSupabaseClient();
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [available, setAvailable] = useState(true);
  const [paying, setPaying] = useState(false);
  const [method, setMethod] = useState<Method>('COD_CASH');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [showTasks, setShowTasks] = useState(false);

  const availabilityQuery = useQuery({
    queryKey: ['rider-home', 'availability', userId],
    queryFn: async () => {
      const { data } = await client
        .from('delivery_partners')
        .select('is_available')
        .eq('user_id', userId)
        .maybeSingle();
      return (data as { is_available: boolean } | null)?.is_available ?? null;
    },
  });
  useEffect(() => {
    if (typeof availabilityQuery.data === 'boolean') setAvailable(availabilityQuery.data);
  }, [availabilityQuery.data]);

  const runsQuery = useQuery({
    queryKey: ['delivery-ws', 'runs', userId],
    refetchInterval: 20_000,
    queryFn: async () => {
      const { data, error } = await client
        .from('delivery_runs')
        .select(
          'id, run_number, status, stops:delivery_stops(id, stop_sequence, stop_type, label, address, status)',
        )
        .order('created_at', { ascending: false })
        .limit(30);
      if (error) throw error;
      return (data ?? []) as unknown as RunRow[];
    },
  });

  const activeRuns = (runsQuery.data ?? []).filter(
    (run) => !['COMPLETED', 'CANCELLED', 'FAILED'].includes(run.status),
  );
  const current = activeRuns[0] ?? null;
  const inTransit = current?.status === 'IN_TRANSIT';

  // Share location automatically while a delivery is in progress.
  useEffect(() => {
    if (!inTransit || !current || !navigator.geolocation) return;
    const runId = current.id;
    const send = () => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          void client.rpc('record_delivery_location', {
            p_run_id: runId,
            p_lat: pos.coords.latitude,
            p_lng: pos.coords.longitude,
            p_speed_mps: pos.coords.speed,
            p_heading_deg: pos.coords.heading,
          });
        },
        () => undefined,
        { enableHighAccuracy: true, timeout: 8000 },
      );
    };
    send();
    const timer = window.setInterval(send, 30_000);
    return () => window.clearInterval(timer);
  }, [inTransit, current, client]);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['delivery-ws', 'runs', userId] }),
      queryClient.invalidateQueries({ queryKey: ['rider-tasks'] }),
    ]);

  const toggleAvailable = async () => {
    const next = !available;
    setAvailable(next);
    await client.from('delivery_partners').update({ is_available: next }).eq('user_id', userId);
  };

  const setRunStatus = async (runId: string, status: string, reason?: string) => {
    const { error } = await client
      .from('delivery_runs')
      .update({ status, ...(reason ? { failure_reason: reason } : {}) })
      .eq('id', runId);
    if (error) setFeedback(error.message);
    await refresh();
    return !error;
  };

  const acceptRun = async (runId: string) => {
    setBusy(true);
    if (await setRunStatus(runId, 'ACCEPTED')) await setRunStatus(runId, 'IN_TRANSIT');
    setBusy(false);
  };

  const completeStop = async (stopId: string) => {
    setBusy(true);
    const { error } = await client
      .from('delivery_stops')
      .update({ status: 'COMPLETED', completed_at: new Date().toISOString() })
      .eq('id', stopId);
    if (error) setFeedback(error.message);
    await refresh();
    setBusy(false);
  };

  const confirmDelivered = async (runId: string) => {
    setBusy(true);
    const amountPaise = Math.max(0, Math.round(Number(amount || '0') * 100));
    const { data: legs } = await client
      .from('delivery_run_fulfillments')
      .select('fulfillment_id')
      .eq('run_id', runId)
      .eq('is_active', true);
    for (const leg of (legs ?? []) as Array<{ fulfillment_id: string }>) {
      await client.rpc('confirm_delivery_collection', {
        p_fulfillment_id: leg.fulfillment_id,
        p_collected_method: method,
        p_collected_paise: amountPaise,
        p_notes: note || null,
      });
    }
    const { error } = await client.rpc('complete_delivery_run_atomic', {
      p_run_id: runId,
      p_pod_note: note || `Delivered (${method} ₹${(amountPaise / 100).toFixed(0)})`,
    });
    setBusy(false);
    if (error) {
      setFeedback(error.message);
      return;
    }
    setPaying(false);
    setAmount('');
    setNote('');
    setFeedback('Delivered. Good job.');
    await refresh();
  };

  const couldNotDeliver = async (runId: string) => {
    const reason = window.prompt('Why could you not deliver?', 'Customer not available');
    if (!reason) return;
    await setRunStatus(runId, 'FAILED', reason);
    await client.rpc('raise_ops_alert', {
      p_alert_type: 'DELIVERY_FAILED',
      p_severity: 'HIGH',
      p_title: 'Delivery failed',
      p_message: reason,
      p_order_id: null,
      p_fulfillment_id: null,
      p_shop_id: null,
      p_town_id: null,
      p_metadata: { run_id: runId },
    });
  };

  const stops = [...(current?.stops ?? [])].sort((a, b) => a.stop_sequence - b.stop_sequence);
  const nextStop = stops.find((stop) => stop.status !== 'COMPLETED' && stop.status !== 'SKIPPED');
  const stepNumber = nextStop ? stops.indexOf(nextStop) + 1 : stops.length;

  return (
    <div className="space-y-4 pb-8">
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-ink p-4 text-white">
        <div>
          <p className="m-0 text-lg font-extrabold">My deliveries</p>
          <p className="m-0 text-xs text-white/75">
            {available ? 'You are on duty. New jobs will show here.' : 'You are off duty.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void toggleAvailable()}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-extrabold ${
            available ? 'bg-cta text-white' : 'bg-white/15 text-white'
          }`}
        >
          <Power className="h-4 w-4" aria-hidden="true" />
          {available ? 'On duty' : 'Off duty'}
        </button>
      </div>

      <FeedbackBanner message={feedback} sticky onDismiss={() => setFeedback(null)} />

      {runsQuery.isLoading ? (
        <CardListSkeleton label="Loading your deliveries..." count={1} rows={3} />
      ) : !current ? (
        <div className="rounded-2xl border border-line bg-white p-8 text-center">
          <Truck className="mx-auto mb-2 h-8 w-8 text-brand" aria-hidden="true" />
          <p className="m-0 text-sm font-extrabold text-ink">No delivery right now</p>
          <p className="m-0 mt-1 text-xs text-muted">
            When the shop assigns you an order, it will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-3 rounded-2xl border border-line bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="m-0 text-xs font-bold text-muted">Job {current.run_number}</p>
            {inTransit ? (
              <span className="rounded-full bg-tint px-2.5 py-0.5 text-[10px] font-bold text-brand">
                Location sharing on
              </span>
            ) : null}
          </div>

          {current.status === 'ASSIGNED' ? (
            <>
              <p className="m-0 text-base font-extrabold text-ink">New delivery for you</p>
              {stops.map((stop) => (
                <p key={stop.id} className="m-0 text-xs text-muted">
                  {stop.stop_type === 'PICKUP' ? 'Pick up' : 'Deliver'}: {stop.label}, {stop.address}
                </p>
              ))}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void acceptRun(current.id)}
                  className="min-h-[48px] flex-1 rounded-xl bg-cta text-sm font-extrabold text-white"
                >
                  Accept delivery
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void setRunStatus(current.id, 'CANCELLED', 'Rejected by delivery partner')}
                  className="min-h-[48px] rounded-xl bg-error-bg px-4 text-sm font-extrabold text-error"
                >
                  Reject
                </button>
              </div>
            </>
          ) : current.status === 'ACCEPTED' ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void setRunStatus(current.id, 'IN_TRANSIT')}
              className="min-h-[48px] w-full rounded-xl bg-cta text-sm font-extrabold text-white"
            >
              Start delivery
            </button>
          ) : (
            <>
              {nextStop?.stop_type === 'PICKUP' ? (
                <>
                  <p className="m-0 text-xs font-bold text-muted">
                    Step {stepNumber} of {stops.length}
                  </p>
                  <p className="m-0 text-base font-extrabold text-ink">Pick up the order</p>
                  <p className="m-0 text-sm text-ink">{nextStop.label}</p>
                  <p className="m-0 flex items-start gap-1 text-xs text-muted">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {nextStop.address}
                  </p>
                  <div className="flex gap-2">
                    <a
                      href={mapsLink(nextStop.address)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-line px-4 text-sm font-extrabold text-brand"
                    >
                      <Navigation className="h-4 w-4" aria-hidden="true" />
                      Navigate
                    </a>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void completeStop(nextStop.id)}
                      className="min-h-[48px] flex-1 rounded-xl bg-cta text-sm font-extrabold text-white"
                    >
                      Picked up
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="m-0 text-xs font-bold text-muted">
                    {stops.length > 0 ? `Step ${stepNumber} of ${stops.length}` : 'Final step'}
                  </p>
                  <p className="m-0 text-base font-extrabold text-ink">Deliver to the customer</p>
                  {nextStop ? (
                    <>
                      <p className="m-0 text-sm text-ink">{nextStop.label}</p>
                      <p className="m-0 flex items-start gap-1 text-xs text-muted">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {nextStop.address}
                      </p>
                    </>
                  ) : null}
                  {paying ? (
                    <div className="space-y-2 rounded-xl border border-line bg-tint/70 p-3">
                      <p className="m-0 text-xs font-extrabold text-ink">How did the customer pay?</p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(Object.keys(METHOD_LABEL) as Method[]).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setMethod(m)}
                            className={`min-h-[40px] rounded-lg border px-2 text-[11px] font-bold ${
                              method === m
                                ? 'border-brand bg-cta text-white'
                                : 'border-line bg-white text-ink'
                            }`}
                          >
                            {METHOD_LABEL[m]}
                          </button>
                        ))}
                      </div>
                      <input
                        type="number"
                        min="0"
                        inputMode="numeric"
                        placeholder="Amount collected (Rs)"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm"
                      />
                      <input
                        type="text"
                        placeholder="UPI reference (optional)"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void confirmDelivered(current.id)}
                          className="min-h-[48px] flex-1 rounded-xl bg-cta text-sm font-extrabold text-white"
                        >
                          Confirm &amp; Mark Delivered
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaying(false)}
                          className="min-h-[48px] rounded-xl border border-line px-4 text-sm font-bold text-ink"
                        >
                          Back
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      {nextStop ? (
                        <a
                          href={mapsLink(nextStop.address)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-line px-4 text-sm font-extrabold text-brand"
                        >
                          <Navigation className="h-4 w-4" aria-hidden="true" />
                          Navigate
                        </a>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setPaying(true)}
                        className="min-h-[48px] flex-1 rounded-xl bg-cta text-sm font-extrabold text-white"
                      >
                        Delivered
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => void couldNotDeliver(current.id)}
                    className="w-full text-center text-xs font-bold text-warn-ink underline"
                  >
                    Could not deliver
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}

      {activeRuns.length > 1 ? (
        <p className="m-0 text-center text-xs text-muted">
          {activeRuns.length - 1} more {activeRuns.length - 1 === 1 ? 'delivery' : 'deliveries'} waiting after
          this one.
        </p>
      ) : null}

      <div className="rounded-2xl border border-line bg-white p-3">
        <button
          type="button"
          onClick={() => setShowTasks((open) => !open)}
          className="w-full text-left text-sm font-extrabold text-ink"
        >
          {showTasks ? 'Hide other tasks' : 'My other tasks'}
        </button>
        {showTasks ? (
          <div className="mt-2">
            <RiderTaskDesk />
          </div>
        ) : null}
      </div>
    </div>
  );
}
