import type { Order } from '@/entities/order';

export type IssueKind = 'MISSING_ITEM' | 'WRONG_ITEM' | 'DAMAGED_ITEM' | 'OTHER';

export const ISSUE_KINDS: ReadonlyArray<{ readonly value: IssueKind; readonly label: string }> = [
  { value: 'MISSING_ITEM', label: 'Something is missing' },
  { value: 'WRONG_ITEM', label: 'Wrong item delivered' },
  { value: 'DAMAGED_ITEM', label: 'Item is damaged' },
  { value: 'OTHER', label: 'Something else' },
];

export const DEFAULT_LOST_AFTER_SECONDS = 90;

/** True when the rider's last location is too old to trust as live. */
export function isSignalLost(
  lastSeenIso: string | null | undefined,
  now: number,
  lostAfterSeconds: number = DEFAULT_LOST_AFTER_SECONDS,
): boolean {
  if (!lastSeenIso) return false;
  const seen = new Date(lastSeenIso).getTime();
  if (Number.isNaN(seen)) return false;
  return now - seen > lostAfterSeconds * 1000;
}

export type DoorPayState = 'hidden' | 'cash' | 'upi' | 'upi_failed';

export interface PaymentRow {
  readonly method: string;
  readonly status: string;
  readonly created_at: string;
}

/**
 * What the customer sees about paying the rider. Cash and UPI are both paid at the
 * door; the rider confirms in their app, so the customer never marks anything paid.
 */
export function doorPayState(
  order: Pick<Order, 'status' | 'payment_method' | 'payment_status'>,
  payments: ReadonlyArray<PaymentRow>,
): DoorPayState {
  if (order.status !== 'OUT_FOR_DELIVERY') return 'hidden';
  if (order.payment_status === 'PAID') return 'hidden';
  if (order.payment_method === 'COD') return 'cash';
  const latest = [...payments]
    .filter((p) => p.method.startsWith('UPI'))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  return latest?.status === 'FAILED' ? 'upi_failed' : 'upi';
}

/** Digits only, so the phone number is safe inside a tel: link. */
export function telHref(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/[^\d+]/g, '');
  return digits.length >= 8 ? `tel:${digits}` : null;
}
