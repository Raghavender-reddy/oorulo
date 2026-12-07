import { Bell, BellRing, Check, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { notificationProvider } from '@/shared/config/container';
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

  useEffect(() => {
    if (!user || !isSupabaseConfigured()) {
      return;
    }

    const client = getSupabaseClient();
    const channel = client
      .channel(`user-order-alerts-${user.id}`)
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
              link: isBuyerEvent ? '/orders' : '/seller',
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
    const res = await notificationProvider.registerDeviceToken(user.id);
    if (res.ok) {
      setPushStatus('Order alerts enabled ✓');
    } else {
      setPushStatus(res.error.message);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifications"
        className="relative rounded-full border border-slate-200 bg-white p-2 text-slate-700 hover:border-emerald-300 hover:text-emerald-700"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {alerts.length > 0 ? (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] font-bold text-white">
            {alerts.length}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <span className="text-xs font-bold text-slate-900">Order Alerts</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded p-1 text-slate-400 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {notificationProvider.isSupported() ? (
            <button
              type="button"
              onClick={() => void handleEnablePush()}
              className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <BellRing className="h-3.5 w-3.5" />
              Enable Order Alerts
            </button>
          ) : null}

          {pushStatus ? (
            <p className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-emerald-700">
              <Check className="h-3 w-3" /> {pushStatus}
            </p>
          ) : null}

          <div className="mt-3 max-h-56 space-y-2 overflow-y-auto">
            {alerts.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">
                Real-time order updates appear here automatically.
              </p>
            ) : (
              alerts.map((alert) => (
                <Link
                  key={alert.id}
                  to={alert.link}
                  onClick={() => setOpen(false)}
                  className="block rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-xs hover:border-emerald-300"
                >
                  <p className="font-semibold text-slate-900">{alert.title}</p>
                  <p className="mt-0.5 text-[10px] text-slate-500">{alert.time}</p>
                </Link>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
