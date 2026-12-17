import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Headphones, RotateCcw, Search, Send } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useAuth } from '@/features/auth';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { CardListSkeleton, LoadingRegion, Skeleton } from '@/shared/ui/Skeleton';
import { WorkspaceHeader, WorkspaceUnauthorized } from '@/shared/ui/WorkspaceHeader';

interface TicketRow {
  readonly id: string;
  readonly ticket_number: string;
  readonly order_id?: string | null;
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
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [refundTicketId, setRefundTicketId] = useState<string | null>(null);
  const [refundAmountInr, setRefundAmountInr] = useState('');

  const ticketsQuery = useQuery({
    queryKey: ['support-desk', 'tickets'],
    enabled: Boolean(user && capabilities.canAccessSupport),
    queryFn: async () => {
      const { data, error } = await client
        .from('support_tickets')
        .select('id, ticket_number, order_id, category, subject, status, priority, created_at')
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
    return <WorkspaceUnauthorized workspaceName="Mana Oori Customer Support Desk" />;
  }

  const updateStatus = async (ticketId: string, status: string) => {
    await client.from('support_tickets').update({ status, assigned_to: user.id }).eq('id', ticketId);
    void queryClient.invalidateQueries({ queryKey: ['support-desk', 'tickets'] });
  };

  const escalateTicket = async (ticketId: string) => {
    await client
      .from('support_tickets')
      .update({ priority: 'URGENT', status: 'IN_PROGRESS', assigned_to: user.id })
      .eq('id', ticketId);
    setFeedback('Ticket escalated to URGENT.');
    void queryClient.invalidateQueries({ queryKey: ['support-desk', 'tickets'] });
  };

  const initiateRefund = async (t: TicketRow) => {
    const orderId = t.order_id;
    if (!orderId) {
      setFeedback('Link an order to initiate a refund request.');
      return;
    }
    const amountPaise = Math.round(Number(refundAmountInr || '0') * 100);
    if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
      setFeedback('Enter a valid refund amount in Rs (> 0).');
      return;
    }

    const { data: orderRow, error: orderErr } = await client
      .from('orders')
      .select('total_paise, payment_method, status, payment_status')
      .eq('id', orderId)
      .maybeSingle();

    if (orderErr || !orderRow) {
      setFeedback(orderErr?.message ?? 'Linked order not found.');
      return;
    }

    if (
      orderRow.payment_method === 'COD' &&
      orderRow.status !== 'DELIVERED' &&
      orderRow.payment_status !== 'PAID'
    ) {
      setFeedback('COD orders cannot be refunded before delivery & cash collection.');
      return;
    }

    if (amountPaise > Number(orderRow.total_paise)) {
      setFeedback('Refund amount cannot exceed the order total.');
      return;
    }

    const { error } = await client.from('refunds').insert({
      order_id: orderId,
      requested_by: user.id,
      amount_paise: amountPaise,
      reason: `Support ticket ${t.ticket_number}: ${t.subject}`,
      status: 'REQUESTED',
    });
    if (!error) {
      setRefundTicketId(null);
      setRefundAmountInr('');
    }
    setFeedback(
      error ? error.message : `Refund request initiated for Finance review (${t.ticket_number}).`,
    );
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

  const tickets = (ticketsQuery.data ?? []).filter((t) => {
    if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
    const q = searchQuery.trim().toLowerCase();
    return (
      !q ||
      t.ticket_number.toLowerCase().includes(q) ||
      t.subject.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4 pb-8">
      <WorkspaceHeader
        title="Customer Support Desk"
        subtitle="Manage open customer tickets, escalations & real-time replies"
        badgeText="Support"
      />

      <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-3">
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 px-3 py-1.5">
          <Search className="h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search ticket number or subject..."
            className="min-w-0 flex-1 text-xs focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-bold"
        >
          <option value="ALL">All Statuses</option>
          <option value="OPEN">OPEN</option>
          <option value="IN_PROGRESS">IN_PROGRESS</option>
          <option value="RESOLVED">RESOLVED</option>
          <option value="CLOSED">CLOSED</option>
        </select>
      </div>

      {feedback ? (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
          {feedback}
        </p>
      ) : null}

      <div className="space-y-2.5">
        {ticketsQuery.isLoading ? (
          <CardListSkeleton label="Loading support tickets…" count={3} rows={2} />
        ) : tickets.length === 0 ? (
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
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void escalateTicket(t.id)}
                    className="inline-flex items-center gap-1 rounded-xl bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800"
                  >
                    <AlertTriangle className="h-3 w-3" />
                    Escalate
                  </button>
                  {t.order_id ? (
                    refundTicketId === t.id ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min="1"
                          step="1"
                          placeholder="Rs"
                          value={refundAmountInr}
                          onChange={(e) => setRefundAmountInr(e.target.value)}
                          className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void initiateRefund(t)}
                          className="rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-bold text-white"
                        >
                          Submit
                        </button>
                        <button
                          type="button"
                          onClick={() => setRefundTicketId(null)}
                          className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setRefundTicketId(t.id);
                          setRefundAmountInr('');
                        }}
                        className="inline-flex items-center gap-1 rounded-xl bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Initiate Refund
                      </button>
                    )
                  ) : null}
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
              </div>

              {selectedId === t.id ? (
                <div className="space-y-2 border-t border-slate-100 pt-2.5">
                  {messagesQuery.isLoading ? (
                    <LoadingRegion label="Loading messages…" className="space-y-2 py-1">
                      <Skeleton className="h-10 w-4/5 rounded-xl" />
                      <Skeleton className="ml-auto h-10 w-3/4 rounded-xl" />
                    </LoadingRegion>
                  ) : null}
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
                      placeholder="Reply as Mana Oori Support..."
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
