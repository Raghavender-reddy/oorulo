import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  PackageCheck,
  PackagePlus,
  ScanBarcode,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useAuth } from '@/features/auth';
import { BarcodeScannerModal } from '@/features/barcode-scanner/ui/BarcodeScannerModal';
import { resolveTownWarehouseId, useOperatingStorefronts } from '@/shared/lib/storefronts';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { FeedbackBanner } from '@/shared/ui/FeedbackBanner';
import { BTN_ACTION_GOLD, BTN_SUBMIT, BTN_WARN } from '@/shared/ui/buttonStyles';
import { CardListSkeleton, LoadingRegion, Skeleton } from '@/shared/ui/Skeleton';
import { Spinner } from '@/shared/ui/Spinner';
import { WorkspaceHeader, WorkspaceUnauthorized } from '@/shared/ui/WorkspaceHeader';

type WarehouseTab = 'queue' | 'receiving' | 'history';

interface PickTaskRow {
  readonly id: string;
  readonly order_id: string;
  readonly status: 'PENDING' | 'PICKING' | 'VERIFIED' | 'PACKED' | 'HANDED_OVER';
  readonly notes: string | null;
  readonly created_at: string;
  readonly order?: { readonly order_number?: string | null; readonly status?: string | null } | null;
}

interface VariantOption {
  readonly id: string;
  readonly sku: string;
  readonly package_size: string;
  readonly product: { readonly name: string } | null;
}

interface PickItemRow {
  readonly id: string;
  readonly pick_task_id: string;
  readonly variant_id: string | null;
  readonly item_title: string;
  readonly expected_qty: number;
  readonly picked_qty: number;
  readonly is_damaged: boolean;
}

interface BatchSuggestion {
  readonly batch_id: string;
  readonly batch_number: string;
  readonly expiry_date: string | null;
  readonly remaining_qty: number;
  readonly take_qty: number;
}

function PickItemLine({ item }: { readonly item: PickItemRow }) {
  const client = getSupabaseClient();
  const batchesQuery = useQuery({
    queryKey: ['warehouse-ws', 'fefo', item.variant_id, item.expected_qty],
    enabled: Boolean(item.variant_id),
    queryFn: async () => {
      const { data, error } = await client.rpc('get_pick_batches', {
        p_variant_id: item.variant_id,
        p_qty: item.expected_qty,
      });
      if (error) throw error;
      return (data ?? []) as BatchSuggestion[];
    },
  });

  const firstBatch = (batchesQuery.data ?? []).find((b) => b.take_qty > 0);

  return (
    <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-line bg-tint px-2.5 py-1.5">
      <p className="text-[11px] font-semibold text-ink">
        {item.item_title} × {item.expected_qty}
        {item.is_damaged ? <span className="ml-1 text-error">• shortage reported</span> : null}
      </p>
      {firstBatch ? (
        <p className="text-[10px] font-bold text-brand">
          FEFO: {firstBatch.batch_number} ({firstBatch.expiry_date ?? 'no expiry'}) · take{' '}
          {firstBatch.take_qty}
        </p>
      ) : batchesQuery.isLoading ? (
        <span className="inline-flex items-center gap-1 text-[10px] text-muted/60">
          <Spinner size="sm" />
          Checking batches…
        </span>
      ) : (
        <p className="text-[10px] font-semibold text-gold">No batch available</p>
      )}
    </div>
  );
}

export function WarehouseWorkspacePage() {
  const { user, capabilities } = useAuth();
  const { currentStorefront } = useOperatingStorefronts();
  const client = getSupabaseClient();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<WarehouseTab>('queue');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [scannerTaskId, setScannerTaskId] = useState<string | null>(null);
  const [receiveVariantId, setReceiveVariantId] = useState('');
  const [receiveQty, setReceiveQty] = useState('10');
  const [receiveBatch, setReceiveBatch] = useState('RCV-01');
  const [receiveExpiry, setReceiveExpiry] = useState('');

  const tasksQuery = useQuery({
    queryKey: ['warehouse-ws', 'pick-tasks'],
    enabled: Boolean(user && capabilities.canAccessWarehouse),
    queryFn: async () => {
      const { data, error } = await client
        .from('order_pick_tasks')
        .select('id, order_id, status, notes, created_at, order:orders(order_number, status)')
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as unknown as PickTaskRow[];
    },
  });

  const variantsQuery = useQuery({
    queryKey: ['warehouse-ws', 'variants'],
    enabled: Boolean(user && capabilities.canAccessWarehouse && tab === 'receiving'),
    queryFn: async () => {
      const { data, error } = await client
        .from('product_variants')
        .select('id, sku, package_size, product:products(name)')
        .eq('is_active', true)
        .limit(60);
      if (error) throw error;
      return (data ?? []) as unknown as VariantOption[];
    },
  });

  const activeTaskIds = (tasksQuery.data ?? []).map((t) => t.id);
  const pickItemsQuery = useQuery({
    queryKey: ['warehouse-ws', 'pick-items', activeTaskIds.join(',')],
    enabled: Boolean(user && capabilities.canAccessWarehouse && activeTaskIds.length > 0),
    queryFn: async () => {
      const { data, error } = await client
        .from('order_pick_items')
        .select('id, pick_task_id, variant_id, item_title, expected_qty, picked_qty, is_damaged')
        .in('pick_task_id', activeTaskIds);
      if (error) throw error;
      return (data ?? []) as PickItemRow[];
    },
  });

  if (!user || !capabilities.canAccessWarehouse) {
    return <WorkspaceUnauthorized workspaceName="Oorulo Warehouse Operations" />;
  }

  const transitionTask = async (taskId: string, nextStatus: PickTaskRow['status']) => {
    setFeedback(null);
    const targetTask = (tasksQuery.data ?? []).find((t) => t.id === taskId);
    const { error } = await client
      .from('order_pick_tasks')
      .update({ status: nextStatus, assigned_to: user.id })
      .eq('id', taskId);
    if (error) {
      setFeedback(error.message);
      return;
    }

    if (nextStatus === 'PICKING' && targetTask?.order_id) {
      const { error: fErr } = await client
        .from('order_fulfillments')
        .update({ fulfillment_status: 'PICKING', updated_at: new Date().toISOString() })
        .eq('order_id', targetTask.order_id);
      if (fErr) {
        setFeedback(`Could not update fulfillment: ${fErr.message}`);
        return;
      }
      const { error: oErr } = await client.rpc('transition_order_status', {
        p_order_id: targetTask.order_id,
        p_to_status: 'PREPARING',
        p_reason: 'Warehouse picking started',
      });
      if (oErr) {
        setFeedback(`Could not move order to preparing: ${oErr.message}`);
        return;
      }
    } else if (nextStatus === 'PACKED') {
      const { error: pErr } = await client.from('packing_tasks').upsert({
        pick_task_id: taskId,
        packed_by: user.id,
        package_count: 1,
        packed_at: new Date().toISOString(),
      });
      if (pErr) {
        setFeedback(`Could not save packing task: ${pErr.message}`);
        return;
      }
      if (targetTask?.order_id) {
        // Transition to READY_FOR_PICKUP so auto_assign_ready_legs picks up warehouse-packed orders.
        const { error: fErr } = await client
          .from('order_fulfillments')
          .update({ fulfillment_status: 'READY_FOR_PICKUP', updated_at: new Date().toISOString() })
          .eq('order_id', targetTask.order_id)
          .in('fulfillment_status', ['PENDING', 'CONFIRMED', 'PICKING', 'PACKED']);
        if (fErr) {
          setFeedback(`Could not mark order ready for pickup: ${fErr.message}`);
          return;
        }
      }
    } else if (nextStatus === 'HANDED_OVER') {
      const { error: hErr } = await client.from('handover_records').insert({
        pick_task_id: taskId,
        handed_over_by: user.id,
        handover_code: `HO-${Date.now().toString().slice(-4)}`,
      });
      if (hErr) {
        setFeedback(`Could not record handover: ${hErr.message}`);
        return;
      }
    }

    setFeedback(`Task moved to ${nextStatus}.`);
    void queryClient.invalidateQueries({ queryKey: ['warehouse-ws', 'pick-tasks'] });
  };

  const handleReportDamage = async (taskId: string) => {
    const { error } = await client
      .from('order_pick_tasks')
      .update({ notes: 'Damaged item reported during picking' })
      .eq('id', taskId);
    setFeedback(error ? error.message : `Damaged item flagged on task #${taskId.slice(0, 6)}.`);
    void queryClient.invalidateQueries({ queryKey: ['warehouse-ws', 'pick-tasks'] });
  };

  const reportShortage = async (task: PickTaskRow, item: PickItemRow) => {
    const { error: itemError } = await client
      .from('order_pick_items')
      .update({ is_damaged: true })
      .eq('id', item.id);
    if (itemError) {
      setFeedback(itemError.message);
      return;
    }

    const { error } = await client.rpc('raise_ops_alert', {
      p_alert_type: 'PICK_SHORTAGE',
      p_severity: 'HIGH',
      p_title: `Shortage: ${item.item_title}`,
      p_message: `Picker reported a shortage of ${item.item_title} on order #${task.order?.order_number ?? task.order_id.slice(0, 8).toUpperCase()}. The customer must be notified before dispatch.`,
      p_order_id: task.order_id,
      p_fulfillment_id: null,
      p_shop_id: null,
      p_town_id: null,
      p_metadata: { pick_task_id: task.id, pick_item_id: item.id },
    });

    setFeedback(
      error
        ? error.message
        : `Shortage reported for ${item.item_title}. An operations alert was raised.`,
    );
    void queryClient.invalidateQueries({ queryKey: ['warehouse-ws', 'pick-items'] });
  };

  const handleGoodsReceive = async (e: FormEvent) => {
    e.preventDefault();
    if (!receiveVariantId) {
      setFeedback('Select a product variant before confirming goods receipt.');
      return;
    }
    const warehouseId =
      currentStorefront?.warehouseId ??
      (await resolveTownWarehouseId(client, currentStorefront?.id));
    if (!warehouseId) {
      setFeedback('No warehouse is configured for this town yet.');
      return;
    }
    const qty = Math.max(1, Number.parseInt(receiveQty, 10) || 1);
    const { error } = await client.rpc('adjust_stock_atomic', {
      p_warehouse_id: warehouseId,
      p_variant_id: receiveVariantId,
      p_movement_type: 'INWARD',
      p_qty_delta: qty,
      p_reason: 'Warehouse goods receiving',
      p_batch_number: receiveBatch.trim() || null,
      p_expiry_date: receiveExpiry || null,
    });
    const whLabel = currentStorefront?.warehouseName ?? currentStorefront?.name ?? 'town warehouse';
    setFeedback(error ? error.message : `Received +${qty} units into ${whLabel}.`);
  };

  const tasks = tasksQuery.data ?? [];
  const activeTasks = tasks.filter(
    (t) => t.status !== 'HANDED_OVER' && t.order?.status !== 'CANCELLED',
  );
  const handedOverTasks = tasks.filter((t) => t.status === 'HANDED_OVER');

  return (
    <div className="space-y-4 pb-8">
      <WorkspaceHeader
        title="Warehouse Operations"
        subtitle="Goods receiving, barcode pick verification, packing & delivery handover"
        badgeText="Warehouse"
      />

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setTab('queue')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            tab === 'queue' ? 'bg-cta text-white' : 'border border-line bg-white text-ink'
          }`}
        >
          <PackageCheck className="h-3.5 w-3.5" />
          Pick &amp; Pack Queue ({activeTasks.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('receiving')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            tab === 'receiving' ? 'bg-cta text-white' : 'border border-line bg-white text-ink'
          }`}
        >
          <PackagePlus className="h-3.5 w-3.5" />
          Goods Receiving
        </button>
        <button
          type="button"
          onClick={() => setTab('history')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
            tab === 'history' ? 'bg-cta text-white' : 'border border-line bg-white text-ink'
          }`}
        >
          <ClipboardList className="h-3.5 w-3.5" />
          Staff History ({handedOverTasks.length})
        </button>
      </div>

      <FeedbackBanner message={feedback} sticky onDismiss={() => setFeedback(null)} />

      {tab === 'queue' ? (
        <div className="space-y-2.5">
          {tasksQuery.isLoading || (activeTasks.length > 0 && pickItemsQuery.isLoading) ? (
            <CardListSkeleton label="Loading pick & pack queue…" count={2} rows={3} />
          ) : activeTasks.length === 0 ? (
            <div className="rounded-2xl border border-line bg-white p-6 text-center text-xs text-muted">
              <PackageCheck className="mx-auto mb-2 h-8 w-8 text-brand" />
              No active pick &amp; pack tasks in queue right now.
            </div>
          ) : (
            activeTasks.map((t) => (
              <div key={t.id} className="space-y-2.5 rounded-2xl border border-line bg-white p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-extrabold text-ink">
                      Order #{t.order?.order_number ?? t.order_id.slice(0, 8).toUpperCase()}
                    </p>
                    <p className="text-[11px] text-muted">
                      Created {new Date(t.created_at).toLocaleString('en-IN')}
                    </p>
                  </div>
                  <span className="rounded-full bg-tint px-2.5 py-0.5 text-[10px] font-bold text-brand">
                    {t.status}
                  </span>
                </div>

                {t.notes ? (
                  <p className="rounded-lg bg-warn-bg px-2.5 py-1 text-[11px] font-medium text-warn-ink">
                    {t.notes}
                  </p>
                ) : null}

                {(pickItemsQuery.data ?? []).filter((i) => i.pick_task_id === t.id).length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-muted/60">
                      Earliest-expiry-first pick list
                    </p>
                    {(pickItemsQuery.data ?? [])
                      .filter((i) => i.pick_task_id === t.id)
                      .map((item) => (
                        <div key={item.id} className="flex items-center gap-1.5">
                          <div className="min-w-0 flex-1">
                            <PickItemLine item={item} />
                          </div>
                          <button
                            type="button"
                            onClick={() => void reportShortage(t, item)}
                            className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-bold transition ${BTN_WARN}`}
                          >
                            Shortage
                          </button>
                        </div>
                      ))}
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  {t.status === 'PENDING' ? (
                    <button
                      type="button"
                      onClick={() => void transitionTask(t.id, 'PICKING')}
                      className={`rounded-xl px-3 py-1.5 text-xs transition ${BTN_ACTION_GOLD}`}
                    >
                      Start Picking
                    </button>
                  ) : null}
                  {t.status === 'PICKING' ? (
                    <button
                      type="button"
                      onClick={() => setScannerTaskId(t.id)}
                      className="inline-flex items-center gap-1 rounded-xl bg-ink px-3 py-1.5 text-xs font-bold text-white"
                    >
                      <ScanBarcode className="h-3.5 w-3.5" />
                      Verify via Barcode
                    </button>
                  ) : null}
                  {t.status === 'VERIFIED' ? (
                    <button
                      type="button"
                      onClick={() => void transitionTask(t.id, 'PACKED')}
                      className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs transition ${BTN_ACTION_GOLD}`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark Packed
                    </button>
                  ) : null}
                  {t.status === 'PACKED' ? (
                    <button
                      type="button"
                      onClick={() => void transitionTask(t.id, 'HANDED_OVER')}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${BTN_SUBMIT}`}
                    >
                      Hand Over to Fleet
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void handleReportDamage(t.id)}
                    className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold transition ${BTN_WARN}`}
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Report Damage
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}

      {tab === 'receiving' ? (
        <form noValidate onSubmit={handleGoodsReceive} className="space-y-3 rounded-2xl border border-line bg-white p-4">
          <h2 className="text-sm font-extrabold text-ink">Goods Receiving &amp; Batch Verification</h2>
          {variantsQuery.isLoading ? (
            <LoadingRegion label="Loading product variants…" className="space-y-2">
              <Skeleton className="h-10 w-full rounded-xl" />
              <Skeleton className="h-10 w-2/3 rounded-xl" />
            </LoadingRegion>
          ) : null}          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <select
              required
              value={receiveVariantId}
              onChange={(e) => setReceiveVariantId(e.target.value)}
              className="rounded-xl border border-line px-3 py-2 text-xs"
            >
              <option value="">Select Product Variant</option>
              {(variantsQuery.data ?? []).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.product?.name ?? v.sku} ({v.package_size})
                </option>
              ))}
            </select>
            <input
              type="number"
              min="1"
              required
              value={receiveQty}
              onChange={(e) => setReceiveQty(e.target.value)}
              placeholder="Received Qty"
              className="rounded-xl border border-line px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={receiveBatch}
              onChange={(e) => setReceiveBatch(e.target.value)}
              placeholder="Batch Number"
              className="rounded-xl border border-line px-3 py-2 text-xs"
            />
            <input
              type="date"
              value={receiveExpiry}
              onChange={(e) => setReceiveExpiry(e.target.value)}
              className="rounded-xl border border-line px-3 py-2 text-xs"
            />
          </div>
          <button type="submit" className={`rounded-xl px-4 py-2 text-xs font-bold transition ${BTN_SUBMIT}`}>
            Confirm Goods Receipt
          </button>
        </form>
      ) : null}

      {tab === 'history' ? (
        <div className="space-y-2">
          {tasksQuery.isLoading ? (
            <CardListSkeleton label="Loading staff history…" count={3} compact rows={1} />
          ) : handedOverTasks.length === 0 ? (
            <p className="rounded-2xl border border-line bg-white p-5 text-xs text-muted">
              No completed handovers yet.
            </p>
          ) : (
            handedOverTasks.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between rounded-2xl border border-line bg-white p-3.5 text-xs"
              >
                <span className="font-bold text-ink">
                  Order #{t.order?.order_number ?? t.order_id.slice(0, 8).toUpperCase()}
                </span>
                <span className="rounded-full bg-tint px-2.5 py-0.5 text-[10px] font-bold text-brand">
                  HANDED_OVER
                </span>
              </div>
            ))
          )}
        </div>
      ) : null}

      <BarcodeScannerModal
        isOpen={scannerTaskId !== null}
        onClose={() => setScannerTaskId(null)}
        title="Verify Picked Item Barcode"
        onDetected={(scan) => {
          const targetId = scannerTaskId;
          setScannerTaskId(null);
          if (!targetId) return;
          void (async () => {
            const { data: match, error: lookupErr } = await client
              .from('product_barcodes')
              .select('variant_id')
              .eq('barcode', scan.code.trim())
              .maybeSingle();
            if (lookupErr || !match?.variant_id) {
              setFeedback(`Barcode ${scan.code} is not linked to any item in this pick task.`);
              return;
            }
            const taskItems = (pickItemsQuery.data ?? []).filter((pi) => pi.pick_task_id === targetId);
            const belongs = taskItems.some((pi) => pi.variant_id === match.variant_id);
            if (!belongs) {
              setFeedback(`Barcode ${scan.code} does not belong to this order's pick task.`);
              return;
            }
            setFeedback(`Verified barcode ${scan.code}.`);
            void transitionTask(targetId, 'VERIFIED');
          })();
        }}
      />
    </div>
  );
}
