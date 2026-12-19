export interface KitchenTask {
  readonly fulfillment_id: string;
  readonly order_id: string;
  readonly order_number: string;
  readonly status: string;
  readonly sla_expires_at: string | null;
  readonly created_at: string;
  readonly items: ReadonlyArray<{ readonly title: string; readonly qty: number }>;
}

/** Seconds left to answer a new order; 0 when the time is up or unknown. */
export function secondsLeft(slaIso: string | null, now: number): number {
  if (!slaIso) return 0;
  const end = new Date(slaIso).getTime();
  if (Number.isNaN(end)) return 0;
  return Math.max(0, Math.ceil((end - now) / 1000));
}

export function countdownLabel(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export type KitchenStep = 'answer' | 'preparing' | 'ready' | 'waiting';

export function kitchenStep(status: string): KitchenStep {
  if (status === 'PENDING') return 'answer';
  if (status === 'CONFIRMED' || status === 'PREPARING') return 'preparing';
  if (status === 'READY_FOR_PICKUP') return 'ready';
  return 'waiting';
}

export const KITCHEN_REJECT_REASONS = [
  'Kitchen is too busy',
  'Item sold out',
  'Closing soon',
  'Other',
] as const;
