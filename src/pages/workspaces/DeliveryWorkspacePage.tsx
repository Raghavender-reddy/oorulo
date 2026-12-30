import { RiderHome } from './rider/RiderHome';
import { RiderTaskDesk } from './rider/RiderTaskDesk';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ClipboardList, MapPin, Navigation, Power, Truck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '@/features/auth';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { FeedbackBanner } from '@/shared/ui/FeedbackBanner';
import { BTN_ACTION_GOLD, BTN_SUBMIT, toggleStatusButtonClass } from '@/shared/ui/buttonStyles';
import { CardListSkeleton, LoadingRegion, Skeleton } from '@/shared/ui/Skeleton';
import { WorkspaceHeader, WorkspaceUnauthorized } from '@/shared/ui/WorkspaceHeader';

type DeliveryTab = 'runs' | 'dispatch' | 'history' | 'mytasks';

interface DeliveryStopRow {
  readonly id: string;
  readonly stop_sequence: number;
  readonly stop_type: 'PICKUP' | 'DROP';
  readonly label: string;
  readonly address: string;
  readonly status: 'PENDING' | 'ARRIVED' | 'COMPLETED' | 'SKIPPED';
}

interface DeliveryRunRow {
  readonly id: string;
  readonly run_number: string;
  readonly run_mode: 'SEPARATE' | 'CONSOLIDATED';
  readonly status: string;
  readonly stops: readonly DeliveryStopRow[];
}

export function DeliveryWorkspacePage() {
  const { user, capabilities } = useAuth();
  const client = getSupabaseClient();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<DeliveryTab>('runs');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [sharingGps, setSharingGps] = useState(false);
  const [isAvailable, setIsAvailable] = useState(true);
  const [dispatchPartnerId, setDispatchPartnerId] = useState('');
  const [dispatchMode, setDispatchMode] = useState<'SEPARATE' | 'CONSOLIDATED'>('SEPARATE');
  const [selectedFulfillments, setSelectedFulfillments] = useState<string[]>([]);
  const [collectionRunId, setCollectionRunId] = useState<string | null>(null);
  const [collectionMethod, setCollectionMethod] = useState<'COD_CASH' | 'UPI_DOOR' | 'PREPAID'>('COD_CASH');
  const [collectionAmountInr, setCollectionAmountInr] = useState('');
  const [collectionNotes, setCollectionNotes] = useState('');

  const isSupervisor =
    capabilities.roles.includes('SUPER_ADMIN') ||
    capabilities.roles.includes('ADMIN') ||
    capabilities.roles.includes('DELIVERY_SUPERVISOR') ||
    capabilities.roles.includes('OPERATIONS_MANAGER');

  const availabilityQuery = useQuery({
    queryKey: ['delivery-ws', 'availability', user?.id],
    enabled: Boolean(user && capabilities.canAccessDelivery),
    queryFn: async () => {
      const { data } = await client
        .from('delivery_partners')
        .select('is_available')
        .eq('user_id', user?.id ?? '')
        .maybeSingle();
      return (data as { is_available: boolean } | null)?.is_available ?? null;
    },
  });
  useEffect(() => {
    if (typeof availabilityQuery.data === 'boolean') setIsAvailable(availabilityQuery.data);
  }, [availabilityQuery.data]);

  const runsQuery = useQuery({
    queryKey: ['delivery-ws', 'runs', user?.id],
    enabled: Boolean(user && capabilities.canAccessDelivery),
    queryFn: async () => {
      const { data, error } = await client
        .from('delivery_runs')
        .select(
          'id, run_number, run_mode, status, stops:delivery_stops(id, stop_sequence, stop_type, label, address, status)',
        )
        .order('created_at', { ascending: false })
        .limit(30);
      if (error) throw error;
      return (data ?? []) as unknown as DeliveryRunRow[];
    },
  });

  const partnersQuery = useQuery({
    queryKey: ['delivery-ws', 'partners'],
    enabled: Boolean(user && capabilities.canAccessDelivery && tab === 'dispatch'),
    queryFn: async () => {
      const { data, error } = await client
        .from('delivery_partners')
        .select('id, vehicle_type, is_available')
        .eq('is_active', true)
        .eq('is_available', true);
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; vehicle_type: string; is_available: boolean }>;
    },
  });

  const fulfillmentsQuery = useQuery({
    queryKey: ['delivery-ws', 'pending-fulfillments'],
    enabled: Boolean(user && capabilities.canAccessDelivery && tab === 'dispatch'),
    queryFn: async () => {
      const { data, error } = await client
        .from('order_fulfillments')
        .select('id, service_slug, delivery_mode, fulfillment_status')
        .in('fulfillment_status', ['PENDING', 'CONFIRMED', 'PICKING', 'PACKED'])
        .limit(30);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        service_slug: string;
        delivery_mode: string;
        fulfillment_status: string;
      }>;
    },
  });

  if (!user || !capabilities.canAccessDelivery) {
    return <WorkspaceUnauthorized workspaceName="Oorulo Delivery Fleet Workspace" />;
  }

  if (!isSupervisor) {
    return <RiderHome userId={user.id} />;
  }

  const toggleAvailability = async () => {
    const next = !isAvailable;
    setIsAvailable(next);
    await client.from('delivery_partners').update({ is_available: next }).eq('user_id', user.id);
    setFeedback(`Partner status: ${next ? 'Available for runs' : 'Offline'}`);
  };

  const updateRunStatus = async (runId: string, nextStatus: string, failureReason?: string) => {
    setFeedback(null);
    if (nextStatus === 'COMPLETED') {
      const { error } = await client.rpc('complete_delivery_run_atomic', {
        p_run_id: runId,
        p_pod_note: 'Delivered with customer confirmation (POD)',
      });
      if (error) {
        setFeedback(error.message);
        return;
      }
      setFeedback('Delivery run & order completed with COD/POD confirmation.');
      void queryClient.invalidateQueries({ queryKey: ['delivery-ws', 'runs', user.id] });
      return;
    }
    const { error } = await client
      .from('delivery_runs')
      .update({
        status: nextStatus,
        ...(failureReason ? { failure_reason: failureReason } : {}),
      })
      .eq('id', runId);
    if (error) {
      setFeedback(error.message);
      return;
    }
    setFeedback(`Run status updated to ${nextStatus}.`);
    void queryClient.invalidateQueries({ queryKey: ['delivery-ws', 'runs', user.id] });
  };

  const autoAssignReady = async () => {
    const { data, error } = await client.rpc('auto_assign_ready_legs', { p_town_id: null });
    setFeedback(
      error
        ? error.message
        : `Auto-assigned ${Number(data ?? 0)} ready leg(s) to the least-loaded riders.`,
    );
    void queryClient.invalidateQueries({ queryKey: ['delivery-ws', 'runs', user.id] });
  };

  const reportFailedDelivery = async (runId: string) => {
    const reason = window.prompt(
      'Why could you not deliver? (customer unreachable, refused, wrong address…)',
      'Customer unavailable at doorstep',
    );
    if (!reason) return;
    await updateRunStatus(runId, 'FAILED', reason);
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

  const completeStop = async (stopId: string) => {
    setFeedback(null);
    const { error } = await client
      .from('delivery_stops')
      .update({ status: 'COMPLETED', completed_at: new Date().toISOString() })
      .eq('id', stopId);
    if (error) {
      setFeedback(error.message);
      return;
    }
    setFeedback('Stop marked completed.');
    void queryClient.invalidateQueries({ queryKey: ['delivery-ws', 'runs', user.id] });
  };

  const pingLiveLocation = (runId: string) => {
    if (!navigator.geolocation) {
      setFeedback('Browser Geolocation unavailable.');
      return;
    }
    setSharingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { error } = await client.rpc('record_delivery_location', {
          p_run_id: runId,
          p_lat: pos.coords.latitude,
          p_lng: pos.coords.longitude,
          p_speed_mps: pos.coords.speed,
          p_heading_deg: pos.coords.heading,
        });
        setSharingGps(false);
        setFeedback(
          error
            ? error.message
            : `Live GPS synced (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}).`,
        );
      },
      (err) => {
        setSharingGps(false);
        setFeedback(`GPS error: ${err.message}`);
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const handleAssignRun = async (e: FormEvent) => {
    e.preventDefault();
    if (!dispatchPartnerId || selectedFulfillments.length === 0) return;
    const { error } = await client.rpc('assign_delivery_run_atomic', {
      p_partner_id: dispatchPartnerId,
      p_fulfillment_ids: selectedFulfillments,
      p_run_mode: dispatchMode,
    });
    if (error) {
      setFeedback(error.message);
      return;
    }
    setSelectedFulfillments([]);
    setFeedback(`${dispatchMode} delivery run assigned.`);
    setTab('runs');
    void queryClient.invalidateQueries({ queryKey: ['delivery-ws', 'runs', user.id] });
  };

  const runs = runsQuery.data ?? [];
  const activeRuns = runs.filter((r) => r.status !== 'COMPLETED' && r.status !== 'CANCELLED');
  const completedRuns = runs.filter((r) => r.status === 'COMPLETED');

  return (
    <div className="space-y-4 pb-8">
      <WorkspaceHeader
        title="Delivery Fleet Workspace"
        subtitle="Separate & consolidated multi-stop runs with live GPS telemetry"
        badgeText="Delivery"
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setTab('runs')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
              tab === 'runs' ? 'bg-cta text-white' : 'border border-line bg-white text-ink'
            }`}
          >
            <Truck className="h-3.5 w-3.5" />
            Active Runs ({activeRuns.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('mytasks')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
              tab === 'mytasks' ? 'bg-cta text-white' : 'border border-line bg-white text-ink'
            }`}
          >
            My tasks
          </button>
          {isSupervisor ? (
            <button
              type="button"
              onClick={() => setTab('dispatch')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
                tab === 'dispatch' ? 'bg-cta text-white' : 'border border-line bg-white text-ink'
              }`}
            >
              Dispatch &amp; Consolidate
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
              tab === 'history' ? 'bg-cta text-white' : 'border border-line bg-white text-ink'
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5" />
            History ({completedRuns.length})
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {isSupervisor ? (
            <button
              type="button"
              onClick={() => void autoAssignReady()}
              className={`rounded-xl px-3 py-2 text-xs transition ${BTN_ACTION_GOLD}`}
            >
              Auto-assign ready legs
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void toggleAvailability()}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs transition ${toggleStatusButtonClass(
              isAvailable,
            )}`}
          >
            <Power className="h-3.5 w-3.5" />
            {isAvailable ? 'Available' : 'Offline'}
          </button>
        </div>
      </div>

      <FeedbackBanner message={feedback} sticky onDismiss={() => setFeedback(null)} />

      {tab === 'runs' ? (
        <div className="space-y-3">
          {runsQuery.isLoading ? (
            <CardListSkeleton label="Loading delivery runs…" count={2} rows={3} />
          ) : activeRuns.length === 0 ? (
            <div className="rounded-2xl border border-line bg-white p-6 text-center text-xs text-muted">
              <Truck className="mx-auto mb-2 h-8 w-8 text-brand" />
              No delivery runs assigned yet.
            </div>
          ) : (
            activeRuns.map((run) => (
              <div key={run.id} className="space-y-3 rounded-2xl border border-line bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-extrabold text-ink">
                    {run.run_number}{' '}
                    <span className="ml-1 rounded-full bg-tint px-2 py-0.5 text-[10px] font-bold text-brand">
                      {run.run_mode}
                    </span>
                  </p>
                  <span className="rounded-full bg-tint px-2.5 py-0.5 text-[10px] font-bold text-brand">
                    {run.status}
                  </span>
                </div>

                <div className="space-y-1.5">
                  {[...(run.stops ?? [])]
                    .sort((a, b) => a.stop_sequence - b.stop_sequence)
                    .map((stop) => (
                      <div
                        key={stop.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-line bg-tint p-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-ink">
                            #{stop.stop_sequence} {stop.stop_type}: {stop.label}
                          </p>
                          <p className="truncate text-[11px] text-muted">
                            <MapPin className="mr-1 inline h-3 w-3" />
                            {stop.address}
                          </p>
                        </div>
                        {stop.status === 'COMPLETED' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-brand">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Done
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void completeStop(stop.id)}
                            className="shrink-0 rounded-lg bg-cta px-2.5 py-1 text-[11px] font-bold text-white"
                          >
                            Complete
                          </button>
                        )}
                      </div>
                    ))}
                </div>

                <div className="flex flex-wrap gap-2">
                  {run.status === 'ASSIGNED' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void updateRunStatus(run.id, 'ACCEPTED')}
                        className="rounded-xl bg-cta px-3 py-1.5 text-xs font-bold text-white"
                      >
                        Accept Run
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void updateRunStatus(run.id, 'CANCELLED', 'Rejected by delivery partner')
                        }
                        className="rounded-xl bg-error-bg px-3 py-1.5 text-xs font-bold text-error"
                      >
                        Reject
                      </button>
                    </>
                  ) : null}
                  {run.status === 'ACCEPTED' ? (
                    <button
                      type="button"
                      onClick={() => void updateRunStatus(run.id, 'IN_TRANSIT')}
                      className="rounded-xl bg-brand px-3 py-1.5 text-xs font-bold text-white"
                    >
                      Start Transit
                    </button>
                  ) : null}
                  {run.status === 'IN_TRANSIT' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setCollectionRunId(run.id);
                          setCollectionNotes('');
                        }}
                        className="rounded-xl bg-cta px-3 py-1.5 text-xs font-bold text-white"
                      >
                        Confirm Door Payment &amp; Complete
                      </button>
                      <button
                        type="button"
                        onClick={() => void reportFailedDelivery(run.id)}
                        className="rounded-xl bg-warn-bg px-3 py-1.5 text-xs font-bold text-warn-ink"
                      >
                        Report Failed
                      </button>
                    </>
                  ) : null}
                  <button
                    type="button"
                    disabled={sharingGps}
                    onClick={() => pingLiveLocation(run.id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-line px-3 py-1.5 text-xs font-bold text-ink"
                  >
                    <Navigation className="h-3.5 w-3.5 text-brand" />
                    {sharingGps ? 'Syncing GPS...' : 'Send Live GPS'}
                  </button>
                </div>

                {collectionRunId === run.id ? (
                  <div className="space-y-2 rounded-xl border border-line bg-tint/70 p-3 text-xs">
                    <p className="font-bold text-ink">Confirm Door Payment Collection (R-DEL-02 / R-PAY-01)</p>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['COD_CASH', 'UPI_DOOR', 'PREPAID'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setCollectionMethod(m)}
                          className={`rounded-lg border px-2 py-1.5 text-[11px] font-bold ${
                            collectionMethod === m
                              ? 'border-brand bg-cta text-white'
                              : 'border-line bg-white text-ink'
                          }`}
                        >
                          {m === 'COD_CASH' ? 'COD Cash' : m === 'UPI_DOOR' ? 'UPI at Door' : 'Prepaid'}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        min="0"
                        step="1"
                        placeholder="Amount collected (Rs)"
                        value={collectionAmountInr}
                        onChange={(e) => setCollectionAmountInr(e.target.value)}
                        className="rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="UPI ref / note (optional)"
                        value={collectionNotes}
                        onChange={(e) => setCollectionNotes(e.target.value)}
                        className="rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void (async () => {
                            const amountPaise = Math.max(0, Math.round(Number(collectionAmountInr || '0') * 100));
                            if (collectionMethod !== 'PREPAID' && amountPaise <= 0) {
                              setFeedback('Enter the amount collected before marking delivered.');
                              return;
                            }
                            const { data: runLegs, error: legsErr } = await client
                              .from('delivery_run_fulfillments')
                              .select('fulfillment_id')
                              .eq('run_id', run.id)
                              .eq('is_active', true);
                            if (legsErr) {
                              setFeedback(legsErr.message);
                              return;
                            }
                            const activeLegs = (runLegs ?? []) as Array<{ fulfillment_id: string }>;
                            const primaryLeg = activeLegs[0];
                            if (primaryLeg) {
                              const { error: collErr } = await client.rpc('confirm_delivery_collection', {
                                p_fulfillment_id: primaryLeg.fulfillment_id,
                                p_collected_method: collectionMethod,
                                p_collected_paise: amountPaise,
                                p_notes:
                                  activeLegs.length > 1
                                    ? `${collectionNotes ? `${collectionNotes} · ` : ''}Consolidated run (${activeLegs.length} legs)`
                                    : collectionNotes || null,
                              });
                              if (collErr) {
                                setFeedback(collErr.message);
                                return;
                              }
                            }
                            const { error: completeErr } = await client.rpc('complete_delivery_run_atomic', {
                              p_run_id: run.id,
                              p_pod_note:
                                collectionNotes || `Delivered (${collectionMethod} ₹${(amountPaise / 100).toFixed(0)})`,
                            });
                            if (completeErr) {
                              setFeedback(completeErr.message);
                              return;
                            }
                            setCollectionRunId(null);
                            setCollectionAmountInr('');
                            setFeedback(`Run ${run.run_number} delivered (${collectionMethod} confirmed).`);
                            void queryClient.invalidateQueries({ queryKey: ['delivery-ws', 'runs', user.id] });
                          })()
                        }
                        className="rounded-lg bg-cta px-3 py-1.5 text-xs font-bold text-white"
                      >
                        Confirm &amp; Mark Delivered
                      </button>
                      <button
                        type="button"
                        onClick={() => setCollectionRunId(null)}
                        className="rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>
      ) : null}

      {tab === 'dispatch' && isSupervisor ? (
        <form onSubmit={handleAssignRun} className="space-y-3 rounded-2xl border border-line bg-white p-4">
          <h2 className="text-sm font-extrabold text-ink">Assign Separate / Consolidated Run</h2>
          {partnersQuery.isLoading || fulfillmentsQuery.isLoading ? (
            <LoadingRegion label="Loading available partners and fulfillments…" className="space-y-2">
              <Skeleton className="h-10 w-full rounded-xl" />
              <Skeleton className="h-10 w-full rounded-xl" />
              <Skeleton className="h-16 w-full rounded-xl" />
            </LoadingRegion>
          ) : null}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <select
              required
              value={dispatchPartnerId}
              onChange={(e) => setDispatchPartnerId(e.target.value)}
              className="rounded-xl border border-line px-3 py-2 text-xs"
            >
              <option value="">Select Available Partner</option>
              {(partnersQuery.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  Partner #{p.id.slice(0, 6)} ({p.vehicle_type})
                </option>
              ))}
            </select>
            <select
              value={dispatchMode}
              onChange={(e) => setDispatchMode(e.target.value as 'SEPARATE' | 'CONSOLIDATED')}
              className="rounded-xl border border-line px-3 py-2 text-xs font-bold"
            >
              <option value="SEPARATE">SEPARATE (Single Fulfillment)</option>
              <option value="CONSOLIDATED">CONSOLIDATED (Multi-Stop)</option>
            </select>
          </div>
          <div className="space-y-1.5">
            {(fulfillmentsQuery.data ?? []).map((f) => (
              <label key={f.id} className="flex items-center gap-2 rounded-xl border border-line p-2 text-xs">
                <input
                  type="checkbox"
                  checked={selectedFulfillments.includes(f.id)}
                  onChange={(e) =>
                    setSelectedFulfillments((prev) =>
                      e.target.checked ? [...prev, f.id] : prev.filter((id) => id !== f.id),
                    )
                  }
                />
                <span>
                  {f.service_slug} • {f.fulfillment_status} (#{f.id.slice(0, 6)})
                </span>
              </label>
            ))}
          </div>
          <button type="submit" className={`rounded-xl px-4 py-2 text-xs font-bold transition ${BTN_SUBMIT}`}>
            Assign Delivery Run
          </button>
        </form>
      ) : null}

      {tab === 'mytasks' ? <RiderTaskDesk /> : null}

      {tab === 'history' ? (
        <div className="space-y-2">
          {runsQuery.isLoading ? (
            <CardListSkeleton label="Loading delivery history…" count={3} compact rows={1} />
          ) : completedRuns.length === 0 ? (
            <p className="rounded-2xl border border-line bg-white p-5 text-xs text-muted">
              No completed delivery runs yet.
            </p>
          ) : (
            completedRuns.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-2xl border border-line bg-white p-3.5 text-xs">
                <span className="font-bold text-ink">
                  {r.run_number} ({r.run_mode})
                </span>
                <span className="rounded-full bg-tint px-2.5 py-0.5 text-[10px] font-bold text-brand">
                  COMPLETED
                </span>
              </div>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
