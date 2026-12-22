import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Clock,
  MessageCircle,
  MessageSquare,
  Minus,
  Package,
  Plus,
  Printer,
  RotateCcw,
  Star,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Order, ReorderBasket } from '@/entities/order';
import { useAuth } from '@/features/auth';
import { useCartStore } from '@/features/cart';
import { OrderChatDrawer } from '@/features/order-chat';
import { useTownContext } from '@/features/town-discovery';
import { orderRepository, paymentGateway } from '@/shared/config/container';
import { formatPaiseToInr } from '@/shared/lib/format';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import { FeedbackBanner } from '@/shared/ui/FeedbackBanner';
import { CardListSkeleton } from '@/shared/ui/Skeleton';
import {
  canCancel,
  cancelFailure,
  delayMinutes,
  isActiveStatus,
  orderPhase,
  refundNote,
} from '../model/orderLife';
import { LiveOrderTrackingCard } from './LiveOrderTrackingCard';

interface SubstitutionRow {
  readonly id: string;
  readonly order_id: string;
  readonly title_snapshot: string;
  readonly proposed_title: string | null;
  readonly proposed_price_paise: number | null;
  readonly substitution_status: string;
  readonly substitution_expires_at: string | null;
}

export function OrdersPage() {
  const { user, openAuthModal } = useAuth();
  const { activeTown } = useTownContext();
  const { replaceCartWithItem, addItem, setDrawerOpen } = useCartStore();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [chatTarget, setChatTarget] = useState<{
    readonly orderId: string;
    readonly orderNumber: string;
    readonly shopName: string;
  } | null>(null);
  const [reviewOrder, setReviewOrder] = useState<Order | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [trackedOrderId, setTrackedOrderId] = useState<string | null>(null);
  const [receiptTarget, setReceiptTarget] = useState<{ order: Order; shopName: string } | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState('Ordered by mistake');
  const [cancelLate, setCancelLate] = useState<Order | null>(null);
  const [cancelDone, setCancelDone] = useState<Order | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Keep delay banners honest without a reload.
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const ordersQuery = useQuery({
    queryKey: ['orders', 'buyer', user?.id],
    enabled: user !== null,
    queryFn: async () => {
      if (!user) {
        return [];
      }
      const res = await orderRepository.listBuyerOrders(user.id);
      if (!res.ok) {
        throw res.error;
      }
      return res.value;
    },
  });

  const reorderQuery = useQuery({
    queryKey: ['orders', 'reorder-baskets', user?.id, activeTown?.id],
    enabled: user !== null && activeTown !== null,
    queryFn: async () => {
      if (!activeTown) {
        return [];
      }
      const res = await orderRepository.getReorderBaskets(activeTown.id, 3);
      return res.ok ? res.value : [];
    },
  });

  const orderIds = (ordersQuery.data ?? []).map((o) => o.id);
  const fulfillmentsQuery = useQuery({
    queryKey: ['orders', 'fulfillments', user?.id, orderIds.join(',')],
    enabled: Boolean(user && isSupabaseConfigured() && orderIds.length > 0),
    queryFn: async () => {
      const { data, error } = await getSupabaseClient()
        .from('order_fulfillments')
        .select('id, order_id, leg_type, service_slug, fulfillment_status, sla_expires_at, collected_method')
        .in('order_id', orderIds);
      if (error) return [];
      return (data ?? []) as Array<{
        id: string;
        order_id: string;
        leg_type?: string;
        service_slug: string;
        fulfillment_status: string;
        sla_expires_at?: string | null;
        collected_method?: string | null;
      }>;
    },
  });

  const fulfillmentIds = (fulfillmentsQuery.data ?? []).map((f) => f.id);  const etaQuery = useQuery({
    queryKey: ['orders', 'leg-etas', fulfillmentIds.join(',')],
    enabled: Boolean(user && isSupabaseConfigured() && fulfillmentIds.length > 0),
    queryFn: async () => {
      const client = getSupabaseClient();
      const entries = await Promise.all(
        fulfillmentIds.map(async (id) => {
          const { data, error } = await client.rpc('estimate_fulfillment_eta', {
            p_fulfillment_id: id,
          });
          const row = Array.isArray(data) ? data[0] : data;
          return [
            id,
            error || !row
              ? null
              : (row as { minutes_remaining: number | null; window_text: string; leg_status: string }),
          ] as const;
        }),
      );
      return Object.fromEntries(entries) as Record<
        string,
        { minutes_remaining: number | null; window_text: string; leg_status: string } | null
      >;
    },
  });

  const substitutionsQuery = useQuery({
    queryKey: ['orders', 'substitutions', user?.id, orderIds.join(',')],
    enabled: Boolean(user && isSupabaseConfigured() && orderIds.length > 0),
    queryFn: async () => {
      const { data, error } = await getSupabaseClient()
        .from('order_items')
        .select(
          'id, order_id, title_snapshot, proposed_title, proposed_price_paise, substitution_status, substitution_expires_at',
        )
        .in('order_id', orderIds)
        .eq('substitution_status', 'PROPOSED');
      if (error) return [];
      return (data ?? []) as SubstitutionRow[];
    },
  });

  const respondSubstitution = async (itemId: string, accept: boolean) => {
    if (!user) {
      return;
    }
    const { error } = await getSupabaseClient().rpc('respond_substitution', {
      p_order_item_id: itemId,
      p_accept: accept,
    });
    setFeedbackMsg(
      error
        ? error.message
        : accept
          ? 'Substitute accepted. Your total has been updated.'
          : 'Substitute declined. The item was removed and your total updated.',
    );
    void queryClient.invalidateQueries({ queryKey: ['orders', 'buyer', user.id] });
    void queryClient.invalidateQueries({ queryKey: ['orders', 'substitutions'] });
  };

  // Live Realtime updates for buyer orders
  useEffect(() => {
    if (!user || !isSupabaseConfigured()) {
      return;
    }

    const client = getSupabaseClient();
    const channel = client
      .channel(`buyer-orders-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'orders',
          filter: `buyer_id=eq.${user.id}`,
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ['orders'] });
        },
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [user, queryClient]);

  if (!user) {
    return (
      <div className="space-y-5 pb-8">
        <header>
          <h1 className="text-[21px] leading-7 font-extrabold text-ink">My orders</h1>
          <p className="text-[12px] text-muted">Your orders will appear here</p>
        </header>

        <div className="rounded-2xl border border-line bg-white p-8 text-center">
          <Package className="mx-auto h-9 w-9 text-brand/40" aria-hidden="true" />
          <h2 className="mt-2 text-base font-extrabold text-ink">No orders yet</h2>
          <p className="mt-1 text-xs text-muted">
            Sign in to see past receipts, reorder baskets and live delivery status.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal('signin')}
            className="mt-4 h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
          >
            Sign in
          </button>
        </div>
      </div>
    );
  }

  const handleReorder = (basket: ReorderBasket) => {
    const availableItems = basket.items.filter((i) => i.is_available);
    const first = availableItems[0];
    if (!first) {
      return;
    }

    const shopMeta = {
      id: basket.shop_id,
      townId: activeTown?.id ?? '',
      name: basket.shop_name,
      slug: basket.shop_slug,
      minOrderPaise: basket.shop_min_order_paise,
      deliveryFeePaise: basket.shop_delivery_fee_paise,
      freeDeliveryAbovePaise: activeTown?.free_delivery_above_paise ?? 0,
      phoneWhatsapp: basket.shop_phone_whatsapp,
      upiId: basket.shop_upi_id,
    };

    replaceCartWithItem(
      shopMeta,
      {
        listingId: first.listing_id,
        title: first.title,
        listingType: first.listing_type,
        pricePaise: first.current_price_paise,
        unitLabel: first.unit_label,
        stockQty: first.stock_qty,
        imageUrl: first.image_url ?? null,
      },
      first.qty,
    );

    for (const next of availableItems.slice(1)) {
      addItem(
        shopMeta,
        {
          listingId: next.listing_id,
          title: next.title,
          listingType: next.listing_type,
          pricePaise: next.current_price_paise,
          unitLabel: next.unit_label,
          stockQty: next.stock_qty,
          imageUrl: next.image_url ?? null,
        },
        next.qty,
      );
    }

    setDrawerOpen(true);
  };

  const handleCancelOrder = async (order: Order, reason: string) => {
    const { error } = await getSupabaseClient().rpc('customer_cancel_order', {
      p_order_id: order.id,
      p_reason: reason || null,
    });
    if (error) {
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      const kind = cancelFailure(error);
      if (kind === 'late') {
        // The shop confirmed while the customer was deciding.
        setCancelLate(order);
      } else {
        setFeedbackMsg(
          kind === 'missing'
            ? 'We could not find this order.'
            : 'Could not cancel right now. Please try again.',
        );
      }
      return;
    }
    setCancelDone(order);
    void queryClient.invalidateQueries({ queryKey: ['orders'] });
  };

  const updateOrderItemQty = async (
    orderId: string,
    itemId: string,
    nextQty: number,
  ) => {
    if (nextQty < 1) {
      const { error } = await getSupabaseClient().rpc('customer_remove_order_item', {
        p_order_id: orderId,
        p_item_id: itemId,
      });
      if (error) {
        setFeedbackMsg(error.message);
        return;
      }
      setFeedbackMsg('Item removed and totals recalculated.');
    } else {
      const { error } = await getSupabaseClient().rpc('customer_update_order_item', {
        p_order_id: orderId,
        p_item_id: itemId,
        p_qty: nextQty,
      });
      if (error) {
        setFeedbackMsg(error.message);
        return;
      }
      setFeedbackMsg('Order updated. Totals recalculated.');
    }
    void queryClient.invalidateQueries({ queryKey: ['orders', 'buyer', user.id] });
  };

  const printOrderBill = (order: Order, shopName: string) => {
    const win = window.open('', '_blank', 'width=420,height=700');
    if (!win) {
      return;
    }
    const escape = (value: string) =>
      value.replace(/[&<>"']/g, (ch) => {
        const map: Record<string, string> = {
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        };
        return map[ch] ?? ch;
      });
    const rows = order.items
      .map(
        (i) =>
          `<tr><td>${escape(i.title_snapshot)} × ${i.qty}</td><td style="text-align:right">${formatPaiseToInr(i.line_total_paise)}</td></tr>`,
      )
      .join('');
    win.document.write(`<!doctype html><html><head><title>${escape(order.order_number)}</title>
      <style>
        body{font-family:system-ui,sans-serif;padding:16px;font-size:12px;color:#06282B}
        h1{font-size:15px;margin:0 0 2px}
        .muted{color:#4C6A6C;font-size:10px}
        table{width:100%;border-collapse:collapse;margin-top:10px}
        td,th{padding:4px 0;border-bottom:1px dashed #E0EEEC;font-size:11px}
        th{text-align:left}
        .totals td{font-weight:600;border:none;padding-top:8px}
        .tag{margin-top:6px;display:inline-block;border:1px solid #4C6A6C;border-radius:4px;padding:2px 6px;font-size:9px}
      </style></head><body>
      <h1>Mana Oori • ${escape(shopName)}</h1>
      <div class="muted">Order ${escape(order.order_number)} • ${new Date(order.created_at).toLocaleString('en-IN')}</div>
      <div class="muted">${escape(order.delivery_address)} • ${escape(order.buyer_phone)}</div>
      <table><thead><tr><th>Item</th><th style="text-align:right">Amount</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <table class="totals">
        <tr><td>Subtotal</td><td style="text-align:right">${formatPaiseToInr(order.subtotal_paise)}</td></tr>
        <tr><td>Delivery fee</td><td style="text-align:right">${formatPaiseToInr(order.delivery_fee_paise)}</td></tr>
        <tr><td>Total</td><td style="text-align:right">${formatPaiseToInr(order.total_paise)}</td></tr>
      </table>
      <div class="tag">${escape(order.payment_method)} • ${escape(order.payment_status.replace(/_/g, ' '))}</div>
      <p class="muted" style="margin-top:10px">Thank you for shopping local with Mana Oori.</p>
      </body></html>`);
    win.document.close();
    win.focus();
    win.print();
  };

  const handleSubmitReview = async () => {
    if (!reviewOrder) {
      return;
    }
    const res = await orderRepository.submitReview({
      orderId: reviewOrder.id,
      shopId: reviewOrder.shop_id,
      townId: reviewOrder.town_id,
      buyerId: user.id,
      rating,
      comment,
    });
    if (res.ok) {
      const { error: ratingError } = await getSupabaseClient().rpc('submit_order_rating', {
        p_order_id: reviewOrder.id,
        p_delivery_rating: rating,
        p_item_ratings: [],
        p_comment: comment.trim() || null,
      });
      setFeedbackMsg(
        ratingError && !ratingError.message.toLowerCase().includes('already')
          ? `Review saved. ${ratingError.message}`
          : 'Thank you! Your review and delivery rating have been saved.',
      );
      setReviewOrder(null);
      setComment('');
    } else {
      setFeedbackMsg(res.error.message);
    }
  };

  const orders = ordersQuery.data ?? [];
  const reorderBaskets = reorderQuery.data ?? [];
  const latestActiveOrder =
    orders.find((o) => o.id === trackedOrderId) ??
    orders.find((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED') ??
    orders[0] ??
    null;

  const dateLabel = (iso: string) => {
    const d = new Date(iso);
    const today = new Date();
    return d.toDateString() === today.toDateString()
      ? 'Today'
      : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  };

  const orderHasFood = (row: Order) =>
    row.items.some((item) => item.listing_type === 'SERVICE');

  const reorderOrder = (row: Order) => {
    const basket = reorderBaskets.find((b) => b.order_id === row.id);
    if (basket) {
      handleReorder(basket);
      return;
    }
    navigate('/cart');
  };

  return (
    <div className="space-y-5 pb-8">
      <header className="flex items-end justify-between gap-2">
        <div>
          <h1 className="text-[21px] leading-7 font-extrabold text-ink">My orders</h1>
          <p className="text-[12px] text-muted">
            {orders.length === 0
              ? 'Your orders will appear here'
              : `${orders.length} ${orders.length === 1 ? 'order' : 'orders'} · Today ${orders.filter((o) => dateLabel(o.created_at) === 'Today').length} deliveries`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/home')}
          className="rounded-xl bg-tint px-3 py-2 text-[11px] font-extrabold text-brand"
        >
          Start shopping
        </button>
      </header>

      <FeedbackBanner message={feedbackMsg} sticky onDismiss={() => setFeedbackMsg(null)} />

      {latestActiveOrder ? (
        <div id="live-tracking-card">
          <LiveOrderTrackingCard
          order={latestActiveOrder}
          townName={activeTown?.name ?? 'Makthal'}
          onRate={() => setReviewOrder(latestActiveOrder)}
          onOrderChanged={() => void queryClient.invalidateQueries({ queryKey: ['orders'] })}
          onOpenChat={() => {
            setChatTarget({
              orderId: latestActiveOrder.id,
              orderNumber: latestActiveOrder.order_number,
              shopName: latestActiveOrder.shop?.name ?? 'Store',
            });
          }}
        />
        </div>
      ) : null}

      {(substitutionsQuery.data ?? []).length > 0 ? (
        <section className="space-y-2.5 rounded-2xl border border-gold bg-gold/30 p-3.5">
          <h2 className="text-sm font-extrabold text-ink">Some items changed</h2>
          {(substitutionsQuery.data ?? []).map((sub) => (
            <div
              key={sub.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-white p-3"
            >
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-ink">
                  {sub.title_snapshot} → {sub.proposed_title ?? 'alternative item'}
                </p>
                <p className="text-[11px] text-muted">
                  {sub.proposed_price_paise !== null
                    ? `${formatPaiseToInr(sub.proposed_price_paise)} • `
                    : ''}
                  {sub.substitution_expires_at
                    ? `Reply before ${new Date(sub.substitution_expires_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`
                    : 'Reply to confirm or remove this item'}
                </p>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button
                  type="button"
                  onClick={() => void respondSubstitution(sub.id, true)}
                  className="rounded-lg bg-brand px-2.5 py-1.5 text-[11px] font-extrabold text-white"
                >
                  Accept
                </button>
                <button
                  type="button"
                  onClick={() => void respondSubstitution(sub.id, false)}
                  className="rounded-lg border border-line bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-ink"
                >
                  Decline
                </button>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {reorderBaskets.length > 0 ? (
        <section className="space-y-2.5">
          <h2 className="text-[15px] font-extrabold text-ink">Order again</h2>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {reorderBaskets.map((basket) => (
              <div
                key={basket.order_id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-white p-3.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-extrabold text-ink">{basket.shop_name}</p>
                  <p className="mt-0.5 truncate text-[11px] text-muted">
                    {basket.items.map((i) => `${i.title} x${i.qty}`).join(', ')}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!basket.shop_is_open || basket.items.every((i) => !i.is_available)}
                  onClick={() => handleReorder(basket)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-brand px-3 py-2 text-xs font-extrabold text-white disabled:bg-disabled disabled:text-muted"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Reorder
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="space-y-3 md:grid md:grid-cols-2 md:gap-4 md:space-y-0">
        {ordersQuery.isLoading ? (
          <div className="md:col-span-2">
            <CardListSkeleton label="Loading your orders…" count={3} rows={3} />
          </div>
        ) : orders.length === 0 ? (
          <div className="rounded-2xl border border-line bg-white p-8 text-center md:col-span-2">
            <Package className="mx-auto h-9 w-9 text-brand/40" aria-hidden="true" />
            <h2 className="mt-2 text-base font-extrabold text-ink">No orders yet</h2>
            <p className="mt-1 text-xs text-muted">
              Groceries and food you order will show up here.
            </p>
            <button
              type="button"
              onClick={() => navigate('/home')}
              className="mt-4 h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
            >
              Start shopping
            </button>
          </div>
        ) : (
          orders.map((order) => {
            const shopName = order.shop?.name ?? 'Mana Oori Hub';
            const shopWhatsapp = order.shop?.phone_whatsapp ?? '';
            const food = orderHasFood(order);
            const active = isActiveStatus(order.status);
            const phase = orderPhase(order.status);
            const orderLegs = (fulfillmentsQuery.data ?? []).filter((f) => f.order_id === order.id);
            const lateBy = delayMinutes(
              order,
              orderLegs
                .map((f) => etaQuery.data?.[f.id]?.minutes_remaining)
                .find((m): m is number => typeof m === 'number'),
              now,
            );
            const rejectedLeg = orderLegs.find((f) => f.fulfillment_status === 'REJECTED');
            return (
              <article
                key={order.id}
                className="rounded-2xl border border-line bg-white p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-extrabold tracking-wide text-muted uppercase">
                      {dateLabel(order.created_at)} · {food ? 'Food' : 'Grocery'}
                    </p>
                    <p className="truncate text-[13px] font-extrabold text-ink">
                      {order.items.map((i) => i.title_snapshot).join(', ') || shopName}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {new Date(order.created_at).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      · {order.order_number}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-extrabold text-ink">
                      {formatPaiseToInr(order.total_paise)}
                    </p>
                    <span
                      className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                        phase.tone === 'done'
                          ? 'border border-success/40 bg-success-bg text-success'
                          : phase.tone === 'cancelled'
                            ? 'border border-error/40 bg-error-bg text-error'
                            : phase.tone === 'neutral'
                              ? 'bg-disabled text-muted'
                              : phase.tone === 'waiting'
                                ? 'border border-warn-ink/35 bg-warn-bg text-warn-ink'
                                : 'border border-info/40 bg-info-bg text-info'
                      }`}
                    >
                      {phase.label}
                    </span>
                  </div>
                </div>

                {phase.hint && active ? (
                  <p className="mt-2 text-[11px] font-bold text-brand">{phase.hint}</p>
                ) : null}

                {rejectedLeg ? (
                  <div
                    role="alert"
                    className="mt-2 rounded-xl border border-error/30 bg-error-bg px-3 py-2 text-[11px] font-bold text-error"
                  >
                    The restaurant could not accept your food order. We are sorting out the rest of
                    your order. Tap Help if you need us.
                  </div>
                ) : null}

                {lateBy > 0 ? (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-gold bg-gold/30 px-3 py-2">
                    <p className="m-0 text-[11px] font-bold text-ink">
                      Your order is running about {lateBy} min late. Sorry for the wait.
                    </p>
                    <button
                      type="button"
                      onClick={() => navigate('/support')}
                      className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-[11px] font-extrabold text-brand"
                    >
                      Help
                    </button>
                  </div>
                ) : null}

                {(() => {
                  const legs = (fulfillmentsQuery.data ?? []).filter((f) => f.order_id === order.id);
                  if (legs.length === 0) return null;
                  return (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {legs.map((leg) => {
                        const eta = etaQuery.data?.[leg.id] ?? null;
                        const legLabel =
                          order.status === 'CANCELLED' &&
                          leg.fulfillment_status !== 'DELIVERED' &&
                          leg.fulfillment_status !== 'REJECTED'
                            ? 'CANCELLED'
                            : leg.fulfillment_status;
                        return (
                          <span
                            key={leg.id}
                            className="rounded-md bg-tint px-2 py-0.5 text-[10px] font-bold text-brand"
                          >
                            {leg.leg_type === 'RESTAURANT_FOOD' || leg.service_slug === 'food'
                              ? 'Food'
                              : 'Grocery'}
                            : {legLabel.replace(/_/g, ' ')}
                            {eta && order.status !== 'CANCELLED' ? ` · ${eta.window_text}` : ''}
                          </span>
                        );
                      })}
                    </div>
                  );
                })()}

                <ul className="mt-3 space-y-1 border-t border-line pt-2.5 text-xs text-ink">
                  {order.items.map((item) => {
                    const itemId = item.id;
                    return (
                      <li
                        key={itemId ?? item.listing_id}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {item.title_snapshot}
                          {order.status === 'PENDING' ? null : ` × ${item.qty}`}
                        </span>
                        {order.status === 'PENDING' &&
                        !orderLegs.some((l) =>
                          ['CONFIRMED', 'PICKING', 'PACKED', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(
                            l.fulfillment_status,
                          ),
                        ) &&
                        itemId ? (
                          <span className="inline-flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Reduce ${item.title_snapshot}`}
                              onClick={() => void updateOrderItemQty(order.id, itemId, item.qty - 1)}
                              className="rounded-md border border-line p-0.5 text-ink"
                            >
                              <Minus className="h-3 w-3" aria-hidden="true" />
                            </button>
                            <span className="w-4 text-center font-extrabold">{item.qty}</span>
                            <button
                              type="button"
                              aria-label={`Add one more ${item.title_snapshot}`}
                              onClick={() => void updateOrderItemQty(order.id, itemId, item.qty + 1)}
                              className="rounded-md border border-line p-0.5 text-ink"
                            >
                              <Plus className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </span>
                        ) : null}
                        <span className="shrink-0 font-extrabold">
                          {formatPaiseToInr(item.line_total_paise)}
                        </span>
                      </li>
                    );
                  })}
                </ul>

                {order.service_slot ? (
                  <p className="mt-2 inline-flex items-center gap-1 rounded-lg bg-tint px-2.5 py-1 text-[11px] font-bold text-brand">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    Slot: {order.service_slot}
                  </p>
                ) : null}

                {order.status_history && order.status_history.length > 0 ? (
                  <div className="mt-2.5 flex flex-wrap gap-2 border-t border-line pt-2.5">
                    {order.status_history.map((h) => (
                      <span
                        key={h.id}
                        className="inline-flex items-center gap-1 text-[10px] text-muted"
                      >
                        <CheckCircle2 className="h-3 w-3 text-brand" aria-hidden="true" />
                        {h.to_status}
                      </span>
                    ))}
                  </div>
                ) : null}

                <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                  {active ? (
                    <button
                      type="button"
                      onClick={() => {
                        setTrackedOrderId(order.id);
                        document
                          .getElementById('live-tracking-card')
                          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-3 py-2 text-xs font-extrabold text-white"
                    >
                      <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                      Track live
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => reorderOrder(order)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-3 py-2 text-xs font-extrabold text-white"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Order again
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      setChatTarget({
                        orderId: order.id,
                        orderNumber: order.order_number,
                        shopName,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-xs font-extrabold text-ink"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                    Message
                  </button>

                  {shopWhatsapp ? (
                    <a
                      href={paymentGateway.buildWhatsAppOrderSlipUrl(order, shopWhatsapp, shopName)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-brand/25 bg-tint px-3 py-2 text-xs font-extrabold text-brand"
                    >
                      <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      WhatsApp slip
                    </a>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => setReceiptTarget({ order, shopName })}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-xs font-extrabold text-ink"
                  >
                    <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                    Bill
                  </button>

                  {canCancel(order.status) ? (
                    <button
                      type="button"
                      onClick={() => {
                        setCancelReason('Ordered by mistake');
                        setCancelTarget(order);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-error/30 bg-error-bg px-3 py-2 text-xs font-extrabold text-error"
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Cancel
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => navigate(`/support?order=${encodeURIComponent(order.order_number)}`)}
                    className="inline-flex items-center gap-1 rounded-xl border border-line px-3 py-2 text-xs font-extrabold text-ink"
                  >
                    Help
                  </button>

                  {order.status === 'DELIVERED' ? (
                    <button
                      type="button"
                      onClick={() => setReviewOrder(order)}
                      className="inline-flex items-center gap-1 rounded-xl bg-gold px-3 py-2 text-xs font-extrabold text-ink"
                    >
                      <Star className="h-3.5 w-3.5" aria-hidden="true" />
                      Rate
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })
        )}
      </section>

      <OrderChatDrawer
        orderId={chatTarget?.orderId ?? null}
        orderNumber={chatTarget?.orderNumber ?? ''}
        peerLabel={chatTarget?.shopName ?? ''}
        onClose={() => setChatTarget(null)}
      />

      {receiptTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Order bill receipt"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-ink/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-line bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
              <div>
                <h3 className="text-base font-extrabold text-ink">
                  Mana Oori · {receiptTarget.shopName}
                </h3>
                <p className="text-xs text-muted">
                  Order #{receiptTarget.order.order_number} ·{' '}
                  {new Date(receiptTarget.order.created_at).toLocaleString('en-IN')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptTarget(null)}
                className="rounded-lg border border-line px-2.5 py-1 text-xs font-bold text-ink"
              >
                Close
              </button>
            </div>
            <ul className="mt-3 divide-y divide-line text-xs text-ink">
              {receiptTarget.order.items.map((item) => (
                <li key={`${item.listing_id}-${item.title_snapshot}`} className="flex justify-between py-2">
                  <span>
                    {item.title_snapshot} × {item.qty}
                  </span>
                  <span className="font-bold">{formatPaiseToInr(item.line_total_paise)}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 space-y-1 border-t border-line pt-3 text-xs">
              <div className="flex justify-between text-muted">
                <span>Subtotal</span>
                <span>{formatPaiseToInr(receiptTarget.order.subtotal_paise)}</span>
              </div>
              <div className="flex justify-between text-muted">
                <span>Delivery fee</span>
                <span>{formatPaiseToInr(receiptTarget.order.delivery_fee_paise)}</span>
              </div>
              <div className="flex justify-between text-sm font-extrabold text-ink">
                <span>Total</span>
                <span>{formatPaiseToInr(receiptTarget.order.total_paise)}</span>
              </div>
            </div>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => printOrderBill(receiptTarget.order, receiptTarget.shopName)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand py-2.5 text-xs font-extrabold text-white"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                Print receipt
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {cancelTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cancel order"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/55 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5">
            <h3 className="text-base font-extrabold text-ink">Cancel this order?</h3>
            <p className="mt-1 text-xs text-muted">
              You can cancel only until it is confirmed.
            </p>
            <div className="mt-3 space-y-2">
              {['Ordered by mistake', 'Want to change items', 'Taking too long'].map(
                (reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setCancelReason(reason)}
                    className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-xs font-extrabold ${
                      cancelReason === reason
                        ? 'border-brand bg-tint text-brand'
                        : 'border-line bg-white text-ink'
                    }`}
                  >
                    {reason}
                    <span
                      className={`h-3.5 w-3.5 rounded-full border-2 ${
                        cancelReason === reason ? 'border-brand bg-brand' : 'border-line'
                      }`}
                    />
                  </button>
                ),
              )}
            </div>
            <div className="mt-4 space-y-2">
              <button
                type="button"
                onClick={() => {
                  const target = cancelTarget;
                  setCancelTarget(null);
                  void handleCancelOrder(target, cancelReason);
                }}
                className="h-11 w-full rounded-xl bg-error text-xs font-extrabold text-white"
              >
                Yes, cancel order
              </button>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="h-11 w-full rounded-xl border border-line text-xs font-extrabold text-ink"
              >
                Keep my order
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {cancelLate ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cannot cancel"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/55 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5">
            <h3 className="text-base font-extrabold text-ink">Too late to cancel</h3>
            <p className="mt-1 text-xs text-muted">
              The shop already confirmed order {cancelLate.order_number}, so it cannot be cancelled
              now. If something is wrong, talk to us and we will help.
            </p>
            <div className="mt-4 space-y-2">
              <button
                type="button"
                onClick={() => navigate('/support')}
                className="h-11 w-full rounded-xl bg-brand text-xs font-extrabold text-white"
              >
                Get help
              </button>
              <button
                type="button"
                onClick={() => setCancelLate(null)}
                className="h-11 w-full rounded-xl border border-line text-xs font-extrabold text-ink"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {cancelDone ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Order cancelled"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/55 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5">
            <h3 className="text-base font-extrabold text-ink">Order cancelled</h3>
            <p className="mt-1 text-xs text-muted">
              Order {cancelDone.order_number} is cancelled. {refundNote(cancelDone)}
            </p>
            <button
              type="button"
              onClick={() => setCancelDone(null)}
              className="mt-4 h-11 w-full rounded-xl bg-brand text-xs font-extrabold text-white"
            >
              Done
            </button>
          </div>
        </div>
      ) : null}

      {reviewOrder ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/55 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5">
            <h3 className="text-base font-extrabold text-ink">
              Rate {reviewOrder.shop?.name ?? 'Mana Oori'}
            </h3>
            <div className="mt-3 flex gap-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  className="p-1"
                >
                  <Star
                    className={`h-7 w-7 ${
                      star <= rating ? 'fill-gold text-gold' : 'text-line'
                    }`}
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="How was product freshness or service quality?"
              className="mt-3 w-full rounded-xl border border-line bg-bg p-3 text-sm text-ink focus:border-brand focus:outline-none"
            />
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setReviewOrder(null)}
                className="h-11 flex-1 rounded-xl border border-line text-xs font-extrabold text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSubmitReview()}
                className="h-11 flex-1 rounded-xl bg-brand text-xs font-extrabold text-white"
              >
                Submit review
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
