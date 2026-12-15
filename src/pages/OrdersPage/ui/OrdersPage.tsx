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
import type { Order, OrderStatus, ReorderBasket } from '@/entities/order';
import { useAuth } from '@/features/auth';
import { useCartStore } from '@/features/cart';
import { OrderChatDrawer } from '@/features/order-chat';
import { useTownContext } from '@/features/town-discovery';
import { orderRepository, paymentGateway } from '@/shared/config/container';
import { formatPaiseToInr } from '@/shared/lib/format';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import { LiveOrderTrackingCard } from './LiveOrderTrackingCard';

const STATUS_BADGE: Record<OrderStatus, string> = {
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  CONFIRMED: 'bg-blue-50 text-blue-800 border-blue-200',
  PREPARING: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  OUT_FOR_DELIVERY: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  DELIVERED: 'bg-emerald-600 text-white border-emerald-600',
  CANCELLED: 'bg-slate-100 text-slate-600 border-slate-200',
};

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

  const [chatTarget, setChatTarget] = useState<{
    readonly orderId: string;
    readonly orderNumber: string;
    readonly shopName: string;
  } | null>(null);
  const [reviewOrder, setReviewOrder] = useState<Order | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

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
          void queryClient.invalidateQueries({ queryKey: ['orders', 'buyer', user.id] });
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
        <LiveOrderTrackingCard townName={activeTown?.name ?? 'Green Park Colony'} />

        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs">
          <Package className="mx-auto h-8 w-8 text-[var(--color-brand)]" />
          <h2 className="mt-2 text-base font-bold text-slate-900">Sign in for your full order history</h2>
          <p className="mt-1 text-xs text-slate-600">
            Access past receipts, 1-tap reorder baskets, and direct chat with Mana Oori stores.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal('signin')}
            className="mt-4 rounded-xl bg-[var(--color-brand)] px-5 py-2.5 text-xs font-bold text-white hover:bg-[var(--color-cta)]"
          >
            Sign In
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

  const handleCancelOrder = async (orderId: string) => {
    const reason = window.prompt(
      'Why are you cancelling? (optional)',
      'Changed my mind',
    );
    const { error } = await getSupabaseClient().rpc('customer_cancel_order', {
      p_order_id: orderId,
      p_reason: reason || null,
    });
    if (error) {
      setFeedbackMsg(error.message);
      return;
    }
    setFeedbackMsg('Order cancelled and stock restored.');
    void queryClient.invalidateQueries({ queryKey: ['orders', 'buyer', user.id] });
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
        body{font-family:system-ui,sans-serif;padding:16px;font-size:12px;color:#111}
        h1{font-size:15px;margin:0 0 2px}
        .muted{color:#555;font-size:10px}
        table{width:100%;border-collapse:collapse;margin-top:10px}
        td,th{padding:4px 0;border-bottom:1px dashed #ddd;font-size:11px}
        th{text-align:left}
        .totals td{font-weight:600;border:none;padding-top:8px}
        .tag{margin-top:6px;display:inline-block;border:1px solid #999;border-radius:4px;padding:2px 6px;font-size:9px}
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
    orders.find((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED') ?? orders[0] ?? null;

  return (
    <div className="space-y-6 pb-8">
      <LiveOrderTrackingCard
        order={latestActiveOrder}
        townName={activeTown?.name ?? 'Green Park Colony'}
        onOpenChat={() => {
          if (latestActiveOrder) {
            setChatTarget({
              orderId: latestActiveOrder.id,
              orderNumber: latestActiveOrder.order_number,
              shopName: latestActiveOrder.shop?.name ?? 'Store',
            });
          }
        }}
      />

      <div>
        <h1 className="text-lg font-extrabold text-slate-900">My Orders &amp; Bookings</h1>
        <p className="text-xs text-slate-500">Live status updates, chat, and 1-tap reorder</p>
      </div>

      {feedbackMsg ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          {feedbackMsg}
        </div>
      ) : null}

      {(substitutionsQuery.data ?? []).length > 0 ? (
        <section className="space-y-2.5 rounded-2xl border border-amber-200 bg-amber-50/80 p-3.5">
          <h2 className="text-sm font-extrabold text-amber-900">Substitution awaiting your reply</h2>
          {(substitutionsQuery.data ?? []).map((sub) => (
            <div
              key={sub.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white p-3"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900">
                  {sub.title_snapshot} → {sub.proposed_title ?? 'alternative item'}
                </p>
                <p className="text-[11px] text-slate-600">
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
                  className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
                >
                  Accept
                </button>
                <button
                  type="button"
                  onClick={() => void respondSubstitution(sub.id, false)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700"
                >
                  Decline
                </button>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {/* 1-Tap Reorder Baskets */}
      {reorderBaskets.length > 0 ? (
        <section className="space-y-2.5">
          <h2 className="text-sm font-bold text-slate-900">1-Tap Reorder</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {reorderBaskets.map((basket) => (
              <div
                key={basket.order_id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900">{basket.shop_name}</p>
                  <p className="mt-0.5 truncate text-xs text-slate-500">
                    {basket.items.map((i) => `${i.title} x${i.qty}`).join(', ')}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!basket.shop_is_open || basket.items.every((i) => !i.is_available)}
                  onClick={() => handleReorder(basket)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-500"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reorder
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Order History & Live Tracking */}
      <section className="space-y-3">
        {ordersQuery.isLoading ? (
          <div className="h-40 animate-pulse rounded-2xl border border-slate-200 bg-white" />
        ) : orders.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
            You haven&apos;t placed any orders yet.
          </div>
        ) : (
          orders.map((order) => {
            const shopName = order.shop?.name ?? 'Local Shop';
            const shopWhatsapp = order.shop?.phone_whatsapp ?? '';
            return (
              <article
                key={order.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-extrabold text-slate-900">
                        {order.order_number}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                          STATUS_BADGE[order.status]
                        }`}
                      >
                        {order.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs font-medium text-slate-600">
                      {shopName} • {new Date(order.created_at).toLocaleString()}
                    </p>
                    {(() => {
                      const legs = (fulfillmentsQuery.data ?? []).filter((f) => f.order_id === order.id);
                      if (legs.length === 0) return null;
                      return (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {legs.map((leg) => {
                            const eta = etaQuery.data?.[leg.id] ?? null;
                            return (
                              <span
                                key={leg.id}
                                className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700"
                              >
                                {leg.leg_type === 'RESTAURANT_FOOD' || leg.service_slug === 'food'
                                  ? 'Restaurant Leg'
                                  : 'Grocery Warehouse'}
                                : {leg.fulfillment_status.replace(/_/g, ' ')}
                                {eta ? ` • ${eta.window_text}` : ''}
                              </span>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>

                  <div className="text-right">
                    <p className="text-sm font-extrabold text-slate-900">
                      {formatPaiseToInr(order.total_paise)}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {order.payment_method} • {order.payment_status.replace(/_/g, ' ')}
                    </p>
                  </div>
                </div>

                <ul className="mt-3 space-y-1 text-xs text-slate-700">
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
                        {order.status === 'PENDING' && itemId ? (
                          <span className="inline-flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Reduce ${item.title_snapshot}`}
                              onClick={() => void updateOrderItemQty(order.id, itemId, item.qty - 1)}
                              className="rounded-md border border-slate-300 p-0.5 text-slate-700"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="w-4 text-center font-bold">{item.qty}</span>
                            <button
                              type="button"
                              aria-label={`Add one more ${item.title_snapshot}`}
                              onClick={() => void updateOrderItemQty(order.id, itemId, item.qty + 1)}
                              className="rounded-md border border-slate-300 p-0.5 text-slate-700"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </span>
                        ) : null}
                        <span className="shrink-0 font-semibold">
                          {formatPaiseToInr(item.line_total_paise)}
                        </span>
                      </li>
                    );
                  })}
                </ul>

                {order.service_slot ? (
                  <p className="mt-2 inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                    <Clock className="h-3 w-3 text-emerald-600" />
                    Slot: {order.service_slot}
                  </p>
                ) : null}

                {order.status_history && order.status_history.length > 0 ? (
                  <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-2.5">
                    {order.status_history.map((h) => (
                      <span
                        key={h.id}
                        className="inline-flex items-center gap-1 text-[10px] text-slate-500"
                      >
                        <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                        {h.to_status}
                      </span>
                    ))}
                  </div>
                ) : null}

                <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() =>
                      setChatTarget({
                        orderId: order.id,
                        orderNumber: order.order_number,
                        shopName,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-emerald-600" />
                    Message Shop
                  </button>

                  {shopWhatsapp ? (
                    <a
                      href={paymentGateway.buildWhatsAppOrderSlipUrl(order, shopWhatsapp, shopName)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      WhatsApp Slip
                    </a>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => printOrderBill(order, shopName)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print Bill
                  </button>

                  {order.status === 'PENDING' ? (
                    <button
                      type="button"
                      onClick={() => void handleCancelOrder(order.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Cancel Order
                    </button>
                  ) : null}

                  {order.status === 'DELIVERED' ? (
                    <button
                      type="button"
                      onClick={() => setReviewOrder(order)}
                      className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                      Rate &amp; Review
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

      {reviewOrder ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              Rate {reviewOrder.shop?.name ?? 'Shop'}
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
                      star <= rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'
                    }`}
                  />
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="How was product freshness or service quality?"
              className="mt-3 w-full rounded-xl border border-slate-300 p-3 text-sm focus:border-emerald-600 focus:outline-none"
            />
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setReviewOrder(null)}
                className="flex-1 rounded-xl border border-slate-300 py-2.5 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSubmitReview()}
                className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white"
              >
                Submit Review
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
