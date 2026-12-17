import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Headphones, MessageSquarePlus, Send } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useAuth } from '@/features/auth';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { CardListSkeleton, LoadingRegion, Skeleton } from '@/shared/ui/Skeleton';

interface SupportTicketRow {
  readonly id: string;
  readonly ticket_number: string;
  readonly category: string;
  readonly subject: string;
  readonly status: string;
  readonly priority: string;
  readonly created_at: string;
}

interface SupportMessageRow {
  readonly id: string;
  readonly body: string;
  readonly is_staff: boolean;
  readonly created_at: string;
}

export function SupportPage() {
  const { user, openAuthModal } = useAuth();
  const client = getSupabaseClient();
  const queryClient = useQueryClient();

  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('ORDER_ISSUE');
  const [firstMessage, setFirstMessage] = useState('');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const ticketsQuery = useQuery({
    queryKey: ['support', 'my-tickets', user?.id],
    enabled: user !== null,
    queryFn: async () => {
      const { data, error } = await client
        .from('support_tickets')
        .select('id, ticket_number, category, subject, status, priority, created_at')
        .eq('user_id', user!.id)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as SupportTicketRow[];
    },
  });

  const messagesQuery = useQuery({
    queryKey: ['support', 'messages', selectedTicketId],
    enabled: selectedTicketId !== null,
    queryFn: async () => {
      const { data, error } = await client
        .from('support_messages')
        .select('id, body, is_staff, created_at')
        .eq('ticket_id', selectedTicketId!)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data ?? []) as SupportMessageRow[];
    },
  });

  if (!user) {
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-2xs">
        <Headphones className="mx-auto h-10 w-10 text-emerald-600" />
        <h1 className="mt-3 text-lg font-extrabold text-slate-900">OoruLo Customer Support</h1>
        <p className="mt-1 text-xs text-slate-500">
          Sign in to raise a support ticket or track your open order queries.
        </p>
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

  const handleCreateTicket = async (e: FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !firstMessage.trim()) return;
    setFeedback(null);

    const { data: ticket, error } = await client
      .from('support_tickets')
      .insert({
        user_id: user.id,
        category,
        subject: subject.trim(),
      })
      .select('id, ticket_number')
      .single();

    if (error || !ticket) {
      setFeedback(error?.message ?? 'Could not create ticket');
      return;
    }

    await client.from('support_messages').insert({
      ticket_id: ticket.id,
      sender_id: user.id,
      is_staff: false,
      body: firstMessage.trim(),
    });

    setSubject('');
    setFirstMessage('');
    setSelectedTicketId(ticket.id);
    setFeedback(`Ticket ${ticket.ticket_number} submitted.`);
    void queryClient.invalidateQueries({ queryKey: ['support', 'my-tickets', user.id] });
  };

  const handleSendReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTicketId || !replyText.trim()) return;
    await client.from('support_messages').insert({
      ticket_id: selectedTicketId,
      sender_id: user.id,
      is_staff: false,
      body: replyText.trim(),
    });
    setReplyText('');
    void queryClient.invalidateQueries({ queryKey: ['support', 'messages', selectedTicketId] });
  };

  const tickets = ticketsQuery.data ?? [];

  return (
    <div className="space-y-4 pb-8">
      <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs">
        <div className="flex items-center gap-2.5">
          <Headphones className="h-5 w-5 text-emerald-600" />
          <div>
            <h1 className="text-base font-extrabold text-slate-900">Customer Support</h1>
            <p className="text-xs text-slate-500">Get help with orders, refunds, or delivery</p>
          </div>
        </div>

        {feedback ? (
          <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
            {feedback}
          </p>
        ) : null}

        <form onSubmit={handleCreateTicket} className="mt-4 space-y-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700"
            >
              <option value="ORDER_ISSUE">Order Issue</option>
              <option value="DELIVERY_DELAY">Delivery Delay</option>
              <option value="PAYMENT_REFUND">Payment / Refund</option>
              <option value="PRODUCT_QUALITY">Product Quality</option>
            </select>
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Short summary of your issue"
              className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900"
            />
          </div>
          <textarea
            rows={2}
            required
            value={firstMessage}
            onChange={(e) => setFirstMessage(e.target.value)}
            placeholder="Describe what happened..."
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
          >
            <MessageSquarePlus className="h-4 w-4" />
            Submit Ticket
          </button>
        </form>
      </div>

      <div className="space-y-2">
        <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">Your Tickets</h2>
        {ticketsQuery.isLoading ? (
          <CardListSkeleton label="Loading tickets…" count={3} compact />
        ) : tickets.length === 0 ? (
          <p className="rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-500">
            No support tickets yet.
          </p>
        ) : (
          tickets.map((t) => (
            <div key={t.id} className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
              <button
                type="button"
                onClick={() => setSelectedTicketId(selectedTicketId === t.id ? null : t.id)}
                className="flex w-full items-center justify-between text-left"
              >
                <div>
                  <p className="text-xs font-bold text-slate-900">{t.subject}</p>
                  <p className="text-[11px] text-slate-500">
                    {t.ticket_number} • {t.category}
                  </p>
                </div>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                  {t.status}
                </span>
              </button>

              {selectedTicketId === t.id ? (
                <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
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
                        {m.is_staff ? 'OoruLo Support' : 'You'}
                      </span>
                      {m.body}
                    </div>
                  ))}
                  <form onSubmit={handleSendReply} className="flex gap-2">
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Write a reply..."
                      className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white"
                    >
                      <Send className="h-3.5 w-3.5" />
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
