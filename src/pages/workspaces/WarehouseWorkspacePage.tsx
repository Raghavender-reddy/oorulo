import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, PackageCheck, ScanBarcode } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/features/auth';
import { BarcodeScannerModal } from '@/features/barcode-scanner/ui/BarcodeScannerModal';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { WorkspaceHeader, WorkspaceUnauthorized } from '@/shared/ui/WorkspaceHeader';

interface PickTaskRow {
  readonly id: string;
  readonly order_id: string;
  readonly status: 'PENDING' | 'PICKING' | 'VERIFIED' | 'PACKED' | 'HANDED_OVER';
  readonly notes: string | null;
  readonly created_at: string;
}

export function WarehouseWorkspacePage() {
  const { user, capabilities } = useAuth();
  const client = getSupabaseClient();
  const queryClient = useQueryClient();

  const [feedback, setFeedback] = useState<string | null>(null);
  const [scannerTaskId, setScannerTaskId] = useState<string | null>(null);

  const tasksQuery = useQuery({
    queryKey: ['warehouse-ws', 'pick-tasks'],
    enabled: Boolean(user && capabilities.canAccessWarehouse),
    queryFn: async () => {
      const { data, error } = await client
        .from('order_pick_tasks')
        .select('id, order_id, status, notes, created_at')
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as PickTaskRow[];
    },
  });

  if (!user || !capabilities.canAccessWarehouse) {
    return <WorkspaceUnauthorized workspaceName="OoruLo Warehouse Operations" />;
  }

  const transitionTask = async (
    taskId: string,
    nextStatus: PickTaskRow['status'],
  ) => {
    setFeedback(null);
    const { error } = await client
      .from('order_pick_tasks')
      .update({ status: nextStatus, assigned_to: user.id })
      .eq('id', taskId);
    if (error) {
      setFeedback(error.message);
      return;
    }

    if (nextStatus === 'PACKED') {
      await client.from('packing_tasks').upsert({
        pick_task_id: taskId,
        packed_by: user.id,
        package_count: 1,
        packed_at: new Date().toISOString(),
      });
    } else if (nextStatus === 'HANDED_OVER') {
      await client.from('handover_records').insert({
        pick_task_id: taskId,
        handed_over_by: user.id,
        handover_code: `HO-${Date.now().toString().slice(-4)}`,
      });
    }

    setFeedback(`Task moved to ${nextStatus}.`);
    void queryClient.invalidateQueries({ queryKey: ['warehouse-ws', 'pick-tasks'] });
  };

  const tasks = tasksQuery.data ?? [];

  return (
    <div className="space-y-4 pb-8">
      <WorkspaceHeader
        title="Warehouse Operations"
        subtitle="Goods receiving, barcode pick verification, packing & delivery handover"
        badgeText="Warehouse"
      />

      {feedback ? (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
          {feedback}
        </p>
      ) : null}

      <div className="space-y-2.5">
        {tasks.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
            <PackageCheck className="mx-auto mb-2 h-8 w-8 text-emerald-600" />
            No active pick &amp; pack tasks in queue right now.
          </div>
        ) : (
          tasks.map((t) => (
            <div
              key={t.id}
              className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-extrabold text-slate-900">
                    Order #{t.order_id.slice(0, 8).toUpperCase()}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Created {new Date(t.created_at).toLocaleString('en-IN')}
                  </p>
                </div>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                  {t.status}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {t.status === 'PENDING' ? (
                  <button
                    type="button"
                    onClick={() => void transitionTask(t.id, 'PICKING')}
                    className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    Start Picking
                  </button>
                ) : null}
                {t.status === 'PICKING' ? (
                  <button
                    type="button"
                    onClick={() => setScannerTaskId(t.id)}
                    className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    <ScanBarcode className="h-3.5 w-3.5" />
                    Verify via Barcode
                  </button>
                ) : null}
                {t.status === 'VERIFIED' ? (
                  <button
                    type="button"
                    onClick={() => void transitionTask(t.id, 'PACKED')}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Mark Packed
                  </button>
                ) : null}
                {t.status === 'PACKED' ? (
                  <button
                    type="button"
                    onClick={() => void transitionTask(t.id, 'HANDED_OVER')}
                    className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    Hand Over to Fleet
                  </button>
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>

      <BarcodeScannerModal
        isOpen={scannerTaskId !== null}
        onClose={() => setScannerTaskId(null)}
        title="Verify Picked Item Barcode"
        onDetected={(scan) => {
          const targetId = scannerTaskId;
          setScannerTaskId(null);
          if (targetId) {
            setFeedback(`Verified barcode ${scan.code}.`);
            void transitionTask(targetId, 'VERIFIED');
          }
        }}
      />
    </div>
  );
}
