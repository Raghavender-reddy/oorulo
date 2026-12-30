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
  readonly lat: number | null;
  readonly lng: number | null;
  readonly status: 'PENDING' | 'ARRIVED' | 'COMPLETED' | 'SKIPPED';
}

interface RunRow {
  readonly id: string;
  readonly run_number: string;
  readonly status: string;
  readonly created_at: string;
  readonly completed_at: string | null;
  readonly failure_reason: string | null;
  readonly stops: readonly StopRow[];
}

type Method = 'COD_CASH' | 'UPI_DOOR' | 'PREPAID';

const METHOD_LABEL: Record<Method, string> = {
  COD_CASH: 'Cash',
  UPI_DOOR: 'UPI at door',
  PREPAID: 'Already paid',
};

function hasCoords(stop: { readonly lat?: number | null; readonly lng?: number | null }): stop is {
  readonly lat: number;
  readonly lng: number;
} {
  return (
    typeof stop.lat === 'number' &&
    Number.isFinite(stop.lat) &&
    typeof stop.lng === 'number' &&
    Number.isFinite(stop.lng)
  );
}

function mapsLink(stop: {
  readonly address: string;
  readonly lat?: number | null;
  readonly lng?: number | null;
}): string {
  if (hasCoords(stop)) {
    return `https://www.google.com/maps/dir/?api=1&destination=${stop.lat},${stop.lng}`;
  }
  const query =
    stop.address.trim().toLowerCase() === 'hub'
      ? 'Oorulo Hub, Makthal, Telangana'
      : stop.address;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function formatRunDate(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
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
          'id, run_number, status, created_at, completed_at, failure_reason, stops:delivery_stops(id, stop_sequence, stop_type, label, address, lat, lng, status)',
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
  const pastRuns = (runsQuery.data ?? []).filter((run) =>
    ['COMPLETED', 'CANCELLED', 'FAILED'].includes(run.status),
  );
  const current = activeRuns[0] ?? null;
  const currentRunId = current?.id ?? null;
  const inTransit = current?.status === 'IN_TRANSIT';

  // Share location automatically while a delivery is in progress.
  // Depend on currentRunId (not object ref current) so 20s query refetches don't reset the 30s timer.
  useEffect(() => {
    if (!inTransit || !currentRunId || !navigator.geolocation) return;
    const send = () => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          void client.rpc('record_delivery_location', {
            p_run_id: currentRunId,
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
  }, [inTransit, currentRunId, client]);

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
    const amountPaise = Math.max(0, Math.round(Number(amount || '0') * 100));
    if (method !== 'PREPAID' && amountPaise <= 0) {
      setFeedback('Enter the amount collected from the customer first.');
      return;
    }
    setBusy(true);
    const { data: legs, error: legsErr } = await client
      .from('delivery_run_fulfillments')
      .select('fulfillment_id')
      .eq('run_id', runId)
      .eq('is_active', true);
    if (legsErr) {
      setBusy(false);
      setFeedback(legsErr.message);
      return;
    }
    const activeLegs = (legs ?? []) as Array<{ fulfillment_id: string }>;
    const primaryLeg = activeLegs[0];
    if (primaryLeg) {
      const { error: collErr } = await client.rpc('confirm_delivery_collection', {
        p_fulfillment_id: primaryLeg.fulfillment_id,
        p_collected_method: method,
        p_collected_paise: amountPaise,
        p_notes:
          activeLegs.length > 1
            ? `${note ? `${note} · ` : ''}Consolidated run (${activeLegs.length} legs)`
            : note || null,
      });
      if (collErr) {
        setBusy(false);
        setFeedback(collErr.message);
        return;
      }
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
              <div className="space-y-2 rounded-xl border border-line bg-bg p-3">
                {stops.map((stop) => (
                  <div key={stop.id} className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="m-0 text-[11px] font-extrabold uppercase text-muted">
                        {stop.stop_type === 'PICKUP' ? 'Pick up' : 'Deliver to'} · {stop.label}
                      </p>
                      <p className="m-0 mt-0.5 flex items-start gap-1 text-xs font-semibold text-ink">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
                        <span>
                          {stop.address.trim().toLowerCase() === 'hub'
                            ? 'Oorulo Hub, Makthal, Telangana'
                            : stop.address}
                        </span>
                      </p>
                    </div>
                    <a
                      href={mapsLink(stop)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-brand"
                    >
                      <Navigation className="h-3 w-3" aria-hidden="true" />
                      Map
                    </a>
                  </div>
                ))}
              </div>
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
            <>
              <div className="space-y-2 rounded-xl border border-line bg-bg p-3">
                {stops.map((stop) => (
                  <div key={stop.id} className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="m-0 text-[11px] font-extrabold uppercase text-muted">
                        {stop.stop_type === 'PICKUP' ? 'Pick up' : 'Deliver to'} · {stop.label}
                      </p>
                      <p className="m-0 mt-0.5 flex items-start gap-1 text-xs font-semibold text-ink">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
                        <span>
                          {stop.address.trim().toLowerCase() === 'hub'
                            ? 'Oorulo Hub, Makthal, Telangana'
                            : stop.address}
                        </span>
                      </p>
                    </div>
                    <a
                      href={mapsLink(stop)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-brand"
                    >
                      <Navigation className="h-3 w-3" aria-hidden="true" />
                      Map
                    </a>
                  </div>
                ))}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void setRunStatus(current.id, 'IN_TRANSIT')}
                className="min-h-[48px] w-full rounded-xl bg-cta text-sm font-extrabold text-white"
              >
                Start delivery
              </button>
            </>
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
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
                    <span>
                      {nextStop.address.trim().toLowerCase() === 'hub'
                        ? 'Oorulo Hub, Makthal, Telangana'
                        : nextStop.address}
                      {hasCoords(nextStop) ? ' · GPS pin ready' : ''}
                    </span>
                  </p>
                  <div className="flex gap-2">
                    <a
                      href={mapsLink(nextStop)}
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
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
                        <span>
                          {nextStop.address}
                          {hasCoords(nextStop) ? ' · GPS pin ready' : ''}
                        </span>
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
                          href={mapsLink(nextStop)}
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

      <section className="space-y-2.5 rounded-2xl border border-line bg-white p-4" aria-label="Past deliveries">
        <div className="flex items-center justify-between gap-2">
          <h2 className="m-0 text-sm font-extrabold text-ink">
            Past deliveries ({pastRuns.length})
          </h2>
        </div>
        {pastRuns.length === 0 ? (
          <p className="m-0 text-xs text-muted">
            Completed deliveries will appear here.
          </p>
        ) : (
          <ul className="m-0 list-none space-y-2 p-0">
            {pastRuns.map((run) => {
              const dropStop =
                run.stops.find((s) => s.stop_type === 'DROP') ?? run.stops[run.stops.length - 1] ?? null;
              const statusTone =
                run.status === 'COMPLETED'
                  ? 'bg-tint text-brand'
                  : run.status === 'FAILED'
                    ? 'bg-error-bg text-error'
                    : 'bg-bg text-muted';
              const statusLabel =
                run.status === 'COMPLETED'
                  ? 'Delivered'
                  : run.status === 'FAILED'
                    ? 'Failed'
                    : 'Cancelled';
              return (
                <li
                  key={run.id}
                  className="rounded-xl border border-line bg-bg/60 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-ink">
                      {dropStop?.label ?? run.run_number}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${statusTone}`}>
                      {statusLabel}
                    </span>
                  </div>
                  <p className="m-0 mt-0.5 text-[11px] text-muted">
                    Job {run.run_number} · {formatRunDate(run.completed_at ?? run.created_at)}
                  </p>
                  {dropStop ? (
                    <div className="mt-1.5 flex items-start justify-between gap-2">
                      <p className="m-0 flex items-start gap-1 text-xs text-ink">
                        <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-muted" aria-hidden="true" />
                        <span>{dropStop.address}</span>
                      </p>
                      <a
                        href={mapsLink(dropStop)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-white px-2 py-1 text-[10px] font-bold text-brand"
                      >
                        <Navigation className="h-3 w-3" aria-hidden="true" />
                        Map
                      </a>
                    </div>
                  ) : null}
                  {run.failure_reason ? (
                    <p className="m-0 mt-1 text-[11px] font-semibold text-error">
                      Reason: {run.failure_reason}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
