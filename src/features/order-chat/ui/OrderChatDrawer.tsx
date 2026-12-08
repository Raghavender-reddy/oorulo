import { Loader2, MessageSquare, Send, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { OrderMessageSchema, type OrderMessage } from '@/entities/order';
import { useAuth } from '@/features/auth';
import { orderRepository } from '@/shared/config/container';
import { getSupabaseClient } from '@/shared/lib/supabase';

export interface OrderChatDrawerProps {
  readonly orderId: string | null;
  readonly orderNumber: string;
  readonly peerLabel: string;
  readonly onClose: () => void;
}

export function OrderChatDrawer({
  orderId,
  orderNumber,
  peerLabel,
  onClose,
}: OrderChatDrawerProps) {
  const { user, profile } = useAuth();
  const [messages, setMessages] = useState<OrderMessage[]>([]);
  const [isLoading, setLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [isSending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!orderId) {
      return;
    }

    let active = true;
    setLoading(true);
    setErrorMsg(null);

    void orderRepository.listOrderMessages(orderId).then((res) => {
      if (!active) {
        return;
      }
      setLoading(false);
      if (res.ok) {
        setMessages(res.value);
      } else {
        setErrorMsg(res.error.message);
      }
    });

    const client = getSupabaseClient();
    const channel = client
      .channel(`order-chat-${orderId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'order_messages',
          filter: `order_id=eq.${orderId}`,
        },
        (payload) => {
          const parsed = OrderMessageSchema.safeParse(payload.new);
          if (parsed.success) {
            setMessages((prev) =>
              prev.some((m) => m.id === parsed.data.id) ? prev : [...prev, parsed.data],
            );
          }
        },
      )
      .subscribe();

    return () => {
      active = false;
      void client.removeChannel(channel);
    };
  }, [orderId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  if (!orderId || !user) {
    return null;
  }

  const handleSend = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!draft.trim()) {
      return;
    }

    setSending(true);
    setErrorMsg(null);

    const res = await orderRepository.sendOrderMessage(
      orderId,
      user.id,
      profile?.full_name ?? 'User',
      draft,
    );
    setSending(false);

    if (!res.ok) {
      setErrorMsg(res.error.message);
      return;
    }

    setDraft('');
    setMessages((prev) => (prev.some((m) => m.id === res.value.id) ? prev : [...prev, res.value]));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Order chat"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
    >
      <div className="flex h-[75dvh] w-full max-w-md flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">{peerLabel}</h3>
              <p className="text-[11px] text-slate-500">Order {orderNumber} • Live Chat</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close order chat"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto bg-slate-50 p-4">
          {isLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
            </div>
          ) : messages.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              No messages yet. Ask about item substitutions, ETA, or service details.
            </p>
          ) : (
            messages.map((msg) => {
              const isMine = msg.sender_id === user.id;
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <span className="mb-0.5 text-[10px] font-medium text-slate-500">
                    {isMine ? 'You' : msg.sender_name}
                  </span>
                  <div
                    className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                      isMine
                        ? 'bg-emerald-600 text-white'
                        : 'border border-slate-200 bg-white text-slate-900'
                    }`}
                  >
                    {msg.body}
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {errorMsg ? (
          <p className="border-t border-red-200 bg-red-50 px-4 py-1.5 text-xs text-red-700">
            {errorMsg}
          </p>
        ) : null}

        <form
          onSubmit={(e) => void handleSend(e)}
          className="flex items-center gap-2 border-t border-slate-200 bg-white p-3"
        >
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Write a message..."
            className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-600 focus:outline-none"
          />
          <button
            type="submit"
            disabled={isSending || !draft.trim()}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );
}
