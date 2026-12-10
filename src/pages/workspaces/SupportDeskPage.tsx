import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Headphones, Send } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useAuth } from '@/features/auth';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { WorkspaceHeader, WorkspaceUnauthorized } from '@/shared/ui/WorkspaceHeader';

interface TicketRow {
  readonly id: string;
  readonly ticket_number: string;
  readonly category: string;
  readonly subject: string;
  readonly status: string;
  readonly priority: string;
  readonly created_at: string;
}

interface MessageRow {
  readonly id: string;
  readonly body: string;
  readonly is_staff: boolean;
  readonly created_at: string;
}

export function SupportDeskPage() {
  const { user, capabilities } = useAuth();
  const client = getSupabaseClient();
  const queryClient = useQueryClient();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reply, setReply] = useState('');

  const ticketsQuery = useQuery({
    queryKey: ['support-desk', 'tickets'],
    enabled: Boolean(user && capabilities.canAccessSupport),
    queryFn: async () => {
      const { data, error } = await client
        .from('support_tickets')
        .select('id, ticket_number, category, subject, status, priority, created_at')
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as TicketRow[];
    },
  });

  const messagesQuery = useQuery({
    queryKey: ['support-desk', 'messages', selectedId],
    enabled: selectedId !== null,
    queryFn: async () => {
      const { data, error } = await client
        .from('support_messages')
        .select('id, body, is_staff, created_at')
        .eq('ticket_id', selectedId!)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data ?? []) as MessageRow[];
    },
  });

  if (!user || !capabilities.canAccessSupport) {
    return <WorkspaceUnauthorized workspaceName="OoruLo Customer Support Desk" />;
  }

  const updateStatus = async (ticketId: string, status: string) => {
    await client.from('support_tickets').update({ status, assigned_to: user.id }).eq('id', ticketId);
    void queryClient.invalidateQueries({ queryKey: ['support-desk', 'tickets'] });
  };

  const sendStaffReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedId || !reply.trim()) return;
    await client.from('support_messages').insert({
      ticket_id: selectedId,
      sender_id: user.id,
      is_staff: true,
      body: reply.trim(),
    });
    setReply('');
    void queryClient.invalidateQueries({ queryKey: ['support-desk', 'messages', selectedId] });
  };

  const tickets = ticketsQuery.data ?? [];

  return (
    <div className="space-y-4 pb-8">
      <WorkspaceHeader
        title="Customer Support Desk"
        subtitle="Manage open customer tickets, escalations & real-time replies"
        badgeText="Support"
      />

      <div className="space-y-2.5">
        {tickets.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
            <Headphones className="mx-auto mb-2 h-8 w-8 text-emerald-600" />
            No support tickets in queue.
          </div>
        ) : (
          tickets.map((t) => (
            <div key={t.id} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedId(selectedId === t.id ? null : t.id)}
                  className="text-left"
                >
                  <p className="text-sm font-extrabold text-slate-900">{t.subject}</p>
                  <p className="text-[11px] text-slate-500">
                    {t.ticket_number} • {t.category} • Priority: {t.priority}
                  </p>
                </button>
                <select
                  value={t.status}
                  onChange={(e) => void updateStatus(t.id, e.target.value)}
                  className="rounded-xl border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700"
                >
                  <option value="OPEN">OPEN</option>
                  <option value="IN_PROGRESS">IN_PROGRESS</option>
                  <option value="RESOLVED">RESOLVED</option>
                  <option value="CLOSED">CLOSED</option>
                </select>
              </div>

              {selectedId === t.id ? (
                <div className="space-y-2 border-t border-slate-100 pt-2.5">
                  {(messagesQuery.data ?? []).map((m) => (
                    <div
                      key={m.id}
                      className={`rounded-xl px-3 py-2 text-xs ${
                        m.is_staff ? 'bg-emerald-50 text-emerald-950' : 'bg-slate-100 text-slate-900'
                      }`}
                    >
                      <span className="block text-[10px] font-bold text-slate-500">
                        {m.is_staff ? 'Support Staff' : 'Customer'}
                      </span>
                      {m.body}
                    </div>
                  ))}
                  <form onSubmit={sendStaffReply} className="flex gap-2">
                    <input
                      type="text"
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                      placeholder="Reply as OoruLo Support..."
                      className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Send
                    </button>
                  </form>
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
