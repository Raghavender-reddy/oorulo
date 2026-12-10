import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, MapPin, Navigation, Truck } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/features/auth';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { WorkspaceHeader, WorkspaceUnauthorized } from '@/shared/ui/WorkspaceHeader';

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

  const [feedback, setFeedback] = useState<string | null>(null);
  const [sharingGps, setSharingGps] = useState(false);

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
        .limit(25);
      if (error) throw error;
      return (data ?? []) as unknown as DeliveryRunRow[];
    },
  });

  if (!user || !capabilities.canAccessDelivery) {
    return <WorkspaceUnauthorized workspaceName="OoruLo Delivery Fleet Workspace" />;
  }

  const updateRunStatus = async (runId: string, nextStatus: string) => {
    setFeedback(null);
    const { error } = await client
      .from('delivery_runs')
      .update({ status: nextStatus })
      .eq('id', runId);
    if (error) {
      setFeedback(error.message);
      return;
    }
    setFeedback(`Run status updated to ${nextStatus}.`);
    void queryClient.invalidateQueries({ queryKey: ['delivery-ws', 'runs', user.id] });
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

  const runs = runsQuery.data ?? [];

  return (
    <div className="space-y-4 pb-8">
      <WorkspaceHeader
        title="Delivery Fleet Workspace"
        subtitle="Separate & consolidated multi-stop runs with live GPS telemetry"
        badgeText="Delivery"
      />

      {feedback ? (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
          {feedback}
        </p>
      ) : null}

      <div className="space-y-3">
        {runs.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
            <Truck className="mx-auto mb-2 h-8 w-8 text-emerald-600" />
            No delivery runs assigned yet.
          </div>
        ) : (
          runs.map((run) => (
            <div key={run.id} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-extrabold text-slate-900">
                    {run.run_number}{' '}
                    <span className="ml-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                      {run.run_mode}
                    </span>
                  </p>
                </div>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                  {run.status}
                </span>
              </div>

              <div className="space-y-1.5">
                {[...(run.stops ?? [])]
                  .sort((a, b) => a.stop_sequence - b.stop_sequence)
                  .map((stop) => (
                    <div
                      key={stop.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900">
                          #{stop.stop_sequence} {stop.stop_type}: {stop.label}
                        </p>
                        <p className="truncate text-[11px] text-slate-500">
                          <MapPin className="mr-1 inline h-3 w-3" />
                          {stop.address}
                        </p>
                      </div>
                      {stop.status === 'COMPLETED' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Done
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void completeStop(stop.id)}
                          className="shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
                        >
                          Complete
                        </button>
                      )}
                    </div>
                  ))}
              </div>

              <div className="flex flex-wrap gap-2">
                {run.status === 'ASSIGNED' ? (
                  <button
                    type="button"
                    onClick={() => void updateRunStatus(run.id, 'ACCEPTED')}
                    className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    Accept Run
                  </button>
                ) : null}
                {run.status === 'ACCEPTED' ? (
                  <button
                    type="button"
                    onClick={() => void updateRunStatus(run.id, 'IN_TRANSIT')}
                    className="rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    Start Transit
                  </button>
                ) : null}
                {run.status === 'IN_TRANSIT' ? (
                  <button
                    type="button"
                    onClick={() => void updateRunStatus(run.id, 'COMPLETED')}
                    className="rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    Complete Run
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={sharingGps}
                  onClick={() => pingLiveLocation(run.id)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700"
                >
                  <Navigation className="h-3.5 w-3.5 text-emerald-600" />
                  {sharingGps ? 'Syncing GPS...' : 'Send Live GPS'}
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
