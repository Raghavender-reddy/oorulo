import { Bell, BellRing, Check, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { enablePush, getPushState, pushSupported, type PushState } from '@/shared/lib/pushNotifications';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';

interface LiveAlert {
  readonly id: string;
  readonly title: string;
  readonly link: string;
  readonly time: string;
}

export function NotificationBell() {
  const { user } = useAuth();
  const [alerts, setAlerts] = useState<LiveAlert[]>([]);
  const [open, setOpen] = useState(false);
  const [pushStatus, setPushStatus] = useState<string | null>(null);
  const [pushState, setPushState] = useState<PushState>('off');

  useEffect(() => {
    if (!open) {
      return;
    }
    void getPushState().then(setPushState);
  }, [open]);

  useEffect(() => {
    if (!user || !isSupabaseConfigured()) {
      return;
    }

    const client = getSupabaseClient();
    const channel = client
      .channel(`user-order-alerts-${user.id}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        (payload) => {
          const record = payload.new as {
            id?: string;
            order_number?: string;
            status?: string;
            buyer_id?: string;
          };
          if (!record?.id || !record.order_number) {
            return;
          }
          const isBuyerEvent = record.buyer_id === user.id;
          const label =
            payload.eventType === 'INSERT'
              ? `New order ${record.order_number} placed`
              : `Order ${record.order_number} is now ${record.status ?? 'updated'}`;

          setAlerts((prev) => [
            {
              id: `${record.id}-${Date.now()}`,
              title: label,
              link: isBuyerEvent ? '/orders' : '/restaurant',
              time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
            ...prev.slice(0, 9),
          ]);
        },
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [user]);

  if (!user) {
    return null;
  }

  const handleEnablePush = async () => {
    const problem = await enablePush();
    setPushStatus(problem ?? 'Order alerts enabled on this phone');
    setPushState(await getPushState());
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifications"
        className="relative rounded-full border border-line bg-white p-2 text-ink hover:border-brand/40 hover:text-brand"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {alerts.length > 0 ? (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-cta px-1 text-[10px] font-bold text-white">
            {alerts.length}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-line bg-white p-3.5 shadow-xl">
          <div className="flex items-center justify-between border-b border-line pb-2">
            <span className="text-xs font-bold text-ink">Order Alerts</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded p-1 text-muted/60 hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {pushSupported() && pushState !== 'on' ? (
            <button
              type="button"
              onClick={() => void handleEnablePush()}
              className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-tint px-3 py-2 text-xs font-semibold text-brand hover:bg-tint"
            >
              <BellRing className="h-3.5 w-3.5" />
              Enable Order Alerts
            </button>
          ) : null}

          {pushState === 'on' || pushStatus ? (
            <p className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-brand">
              <Check className="h-3 w-3" /> {pushState === 'on' ? 'Order alerts are on for this phone' : pushStatus}
            </p>
          ) : null}

          <div className="mt-3 max-h-56 space-y-2 overflow-y-auto">
            {alerts.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted">
                Real-time order updates appear here automatically.
              </p>
            ) : (
              alerts.map((alert) => (
                <Link
                  key={alert.id}
                  to={alert.link}
                  onClick={() => setOpen(false)}
                  className="block rounded-xl border border-line bg-tint p-2.5 text-xs hover:border-brand/40"
                >
                  <p className="font-semibold text-ink">{alert.title}</p>
                  <p className="mt-0.5 text-[10px] text-muted">{alert.time}</p>
                </Link>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
