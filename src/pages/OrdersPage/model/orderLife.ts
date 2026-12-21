import type { Order, OrderStatus } from '@/entities/order';

export type PhaseTone = 'waiting' | 'confirmed' | 'moving' | 'done' | 'cancelled' | 'neutral';

export interface OrderPhase {
  readonly label: string;
  readonly tone: PhaseTone;
  /** One line shown under the order while it is in this phase. */
  readonly hint: string | null;
}

const KNOWN: Record<OrderStatus, OrderPhase> = {
  PENDING: { label: 'Waiting for shop', tone: 'waiting', hint: 'Order sent. Waiting for the shop to confirm.' },
  CONFIRMED: { label: 'Confirmed', tone: 'confirmed', hint: 'The shop confirmed your order.' },
  PREPARING: { label: 'Preparing', tone: 'confirmed', hint: 'Your order is being packed.' },
  OUT_FOR_DELIVERY: { label: 'On the way', tone: 'moving', hint: 'Your rider is on the way.' },
  DELIVERED: { label: 'Delivered', tone: 'done', hint: null },
  CANCELLED: { label: 'Cancelled', tone: 'cancelled', hint: null },
};

/** Old or unknown statuses show a neutral tag, never an error. */
export function orderPhase(status: string): OrderPhase {
  const known = (KNOWN as Record<string, OrderPhase | undefined>)[status];
  if (known) return known;
  const label = status
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());
  return { label: label || 'Order', tone: 'neutral', hint: null };
}

export function isActiveStatus(status: string): boolean {
  return status !== 'DELIVERED' && status !== 'CANCELLED';
}

/** Cancel is only possible before the shop confirms. The server enforces this too. */
export function canCancel(status: string): boolean {
  return status === 'PENDING';
}

/** How long a normal order takes before we call it late (minutes). */
export const LATE_AFTER_MINUTES = 45;

/**
 * Minutes the order is late, or 0. Uses the estimate from the server when it has one,
 * otherwise the time since the order was placed. Never typed by staff.
 */
export function delayMinutes(
  order: Pick<Order, 'status' | 'created_at'>,
  etaMinutesRemaining: number | null | undefined,
  now: number,
): number {
  if (!isActiveStatus(order.status)) return 0;
  if (typeof etaMinutesRemaining === 'number' && etaMinutesRemaining < 0) {
    return Math.abs(etaMinutesRemaining);
  }
  const placed = new Date(order.created_at).getTime();
  if (Number.isNaN(placed)) return 0;
  const elapsed = Math.floor((now - placed) / 60000);
  return elapsed > LATE_AFTER_MINUTES ? elapsed - LATE_AFTER_MINUTES : 0;
}

export type CancelFailure = 'late' | 'missing' | 'other';

/** Maps the server's refusal from customer_cancel_order to a screen. */
export function cancelFailure(error: { code?: string; message?: string }): CancelFailure {
  if (error.code === 'P0013' || /already confirmed/i.test(error.message ?? '')) return 'late';
  if (error.code === 'P0004') return 'missing';
  return 'other';
}

/** What the customer is told about money after cancelling. */
export function refundNote(order: Pick<Order, 'payment_status'>): string {
  return order.payment_status === 'PAID'
    ? 'You had already paid. We will return the money; support will contact you.'
    : 'You had not paid yet, so nothing to refund.';
}
