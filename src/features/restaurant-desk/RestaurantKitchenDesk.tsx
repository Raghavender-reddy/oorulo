import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { FeedbackBanner } from '@/shared/ui/FeedbackBanner';
import {
  countdownLabel,
  kitchenStep,
  KITCHEN_REJECT_REASONS,
  secondsLeft,
  type KitchenTask,
} from './restaurantDesk';

/** New food orders for a restaurant: accept or reject with a countdown, then mark ready. */
export function RestaurantKitchenDesk({ shopId }: { readonly shopId: string }) {
  const client = getSupabaseClient();
  const queryClient = useQueryClient();
  const [now, setNow] = useState(() => Date.now());
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState<string>(KITCHEN_REJECT_REASONS[0]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const tasksQuery = useQuery({
    queryKey: ['kitchen', shopId],
    refetchInterval: 15_000,
    queryFn: async () => {
      const { data, error } = await client.rpc('restaurant_tasks', { p_shop_id: shopId });
      if (error) return [] as KitchenTask[];
      return (data ?? []) as KitchenTask[];
    },
  });

  useEffect(() => {
    const channel = client
      .channel(`kitchen-${shopId}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'order_fulfillments', filter: `shop_id=eq.${shopId}` },
        () => void queryClient.invalidateQueries({ queryKey: ['kitchen', shopId] }),
      )
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [client, queryClient, shopId]);

  const step = async (task: KitchenTask, to: string, why?: string) => {
    setBusy(true);
    const { error } = await client.rpc('transition_fulfillment_leg', {
      p_fulfillment_id: task.fulfillment_id,
      p_to_status: to,
      p_reason: why ?? null,
    });
    setBusy(false);
    if (error) {
      setMessage(error.message);
      return false;
    }
    void queryClient.invalidateQueries({ queryKey: ['kitchen', shopId] });
    return true;
  };

  const accept = async (task: KitchenTask) => {
    if (await step(task, 'CONFIRMED')) {
      await step(task, 'PREPARING');
      setMessage('Order accepted. Start cooking.');
    }
  };

  const reject = async (task: KitchenTask) => {
    if (await step(task, 'REJECTED', reason)) {
      setRejecting(null);
      setMessage('Order rejected. We are telling the customer.');
    }
  };

  const tasks = tasksQuery.data ?? [];
  if (tasks.length === 0 && !message) {
    return (
      <section aria-label="Kitchen" className="rounded-2xl border border-line bg-white p-6 text-center text-sm text-muted">
        {tasksQuery.isLoading ? 'Loading kitchen orders…' : 'No kitchen orders right now.'}
      </section>
    );
  }

  return (
    <section aria-label="Kitchen" className="space-y-2.5">
      <h2 className="m-0 text-sm font-extrabold text-ink">Kitchen</h2>
      <FeedbackBanner message={message} onDismiss={() => setMessage(null)} />
      {tasks.map((task) => {
        const s = kitchenStep(task.status);
        const left = secondsLeft(task.sla_expires_at, now);
        return (
          <article key={task.fulfillment_id} className="space-y-2 rounded-2xl border border-line bg-white p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <p className="m-0 font-extrabold text-ink">
                {s === 'answer' ? 'New order' : 'Order'} #{task.order_number}
              </p>
              {s === 'answer' ? (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                    left > 0 ? 'bg-gold text-ink' : 'bg-error-bg text-error'
                  }`}
                >
                  {left > 0 ? `Answer in ${countdownLabel(left)}` : 'Time is up'}
                </span>
              ) : null}
            </div>
            <ul className="m-0 list-none space-y-0.5 p-0 text-ink">
              {task.items.map((i) => (
                <li key={`${task.fulfillment_id}-${i.title}`}>
                  {i.qty} × {i.title}
                </li>
              ))}
            </ul>

            {s === 'answer' ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void accept(task)}
                  className="rounded-lg bg-brand px-3 py-1.5 text-[11px] font-bold text-white"
                >
                  Accept
                </button>
                <button
                  type="button"
                  onClick={() => setRejecting(task.fulfillment_id)}
                  className="rounded-lg bg-error-bg px-3 py-1.5 text-[11px] font-bold text-error"
                >
                  Reject
                </button>
              </div>
            ) : null}
            {s === 'preparing' ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void step(task, 'READY_FOR_PICKUP').then((ok) => ok && setMessage('Marked ready. A rider will collect it.'))}
                className="rounded-lg bg-brand px-3 py-1.5 text-[11px] font-bold text-white"
              >
                Food is ready for pickup
              </button>
            ) : null}
            {s === 'ready' ? (
              <p className="m-0 font-bold text-brand">Ready. Waiting for the rider.</p>
            ) : null}

            {rejecting === task.fulfillment_id ? (
              <div role="dialog" aria-label="Reject order" className="space-y-1.5 rounded-xl border border-error/30 bg-error-bg p-3">
                <p className="m-0 font-extrabold text-ink">Why can you not make it?</p>
                {KITCHEN_REJECT_REASONS.map((r) => (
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
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void reject(task)}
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
          </article>
        );
      })}
    </section>
  );
}
