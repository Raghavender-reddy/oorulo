import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellRing, CheckCheck } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/features/auth';
import { notificationProvider } from '@/shared/config/container';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { CardListSkeleton } from '@/shared/ui/Skeleton';

interface NotificationRow {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly notification_type: string;
  readonly is_read: boolean;
  readonly created_at: string;
}

export function NotificationsPage() {
  const { user, openAuthModal } = useAuth();
  const client = getSupabaseClient();
  const queryClient = useQueryClient();
  const [pushStatus, setPushStatus] = useState<string | null>(null);

  const notifQuery = useQuery({
    queryKey: ['notifications', 'inbox', user?.id],
    enabled: user !== null,
    queryFn: async () => {
      const { data, error } = await client
        .from('notifications')
        .select('id, title, body, notification_type, is_read, created_at')
        .eq('user_id', user!.id)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as NotificationRow[];
    },
  });

  if (!user) {
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-2xs">
        <Bell className="mx-auto h-10 w-10 text-emerald-600" />
        <h1 className="mt-3 text-lg font-extrabold text-slate-900">Notifications</h1>
        <p className="mt-1 text-xs text-slate-500">Sign in to view order alerts &amp; delivery updates.</p>
        <button
          type="button"
          onClick={() => openAuthModal('signin')}
          className="mt-4 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white"
        >
          Sign In
        </button>
      </div>
    );
  }

  const handleEnablePush = async () => {
    const res = await notificationProvider.registerDeviceToken(user.id);
    setPushStatus(
      res.ok ? 'Push alerts enabled for this device.' : res.error.message,
    );
  };

  const markAllRead = async () => {
    await client
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', user.id)
      .eq('is_read', false);
    void queryClient.invalidateQueries({ queryKey: ['notifications', 'inbox', user.id] });
  };

  const rows = notifQuery.data ?? [];

  return (
    <div className="space-y-4 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs">
        <div>
          <h1 className="text-base font-extrabold text-slate-900">Notifications</h1>
          <p className="text-xs text-slate-500">Live order updates, offers &amp; system alerts</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleEnablePush()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
          >
            <BellRing className="h-3.5 w-3.5" />
            Enable Push
          </button>
          <button
            type="button"
            onClick={() => void markAllRead()}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            Mark Read
          </button>
        </div>
      </div>

      {pushStatus ? (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
          {pushStatus}
        </p>
      ) : null}

      <div className="space-y-2">
        {notifQuery.isLoading ? (
          <CardListSkeleton label="Loading notifications…" count={3} compact />
        ) : rows.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
            You are all caught up! Order and delivery updates will appear here.
          </div>
        ) : (
          rows.map((n) => (
            <div
              key={n.id}
              className={`rounded-2xl border p-3.5 ${
                n.is_read ? 'border-slate-200 bg-white' : 'border-emerald-200 bg-emerald-50/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-extrabold text-slate-900">{n.title}</p>
                <span className="text-[10px] font-medium text-slate-400">
                  {new Date(n.created_at).toLocaleString('en-IN')}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600">{n.body}</p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
