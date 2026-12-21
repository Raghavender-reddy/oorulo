export interface RiderTask {
  readonly run_id: string;
  readonly run_number: string;
  readonly run_status: string;
  readonly fulfillment_id: string;
  readonly fulfillment_status: string;
  readonly order_id: string;
  readonly order_number: string;
  readonly delivery_address: string;
  readonly customer_name: string | null;
  readonly customer_phone: string | null;
  readonly lat: number | null;
  readonly lng: number | null;
  readonly total_paise: number;
  readonly payment_method: string;
  readonly payment_status: string;
}

export type RiderStage = 'pickup' | 'drop';

/** Before the hub pickup is confirmed the rider collects; afterwards they hand over. */
export function stageOf(runStatus: string): RiderStage {
  return runStatus === 'ASSIGNED' || runStatus === 'ACCEPTED' ? 'pickup' : 'drop';
}

/** One card per order; a mixed order has two legs but one drop. */
export function uniqueOrders(tasks: readonly RiderTask[]): RiderTask[] {
  const seen = new Set<string>();
  const out: RiderTask[] = [];
  for (const t of tasks) {
    if (seen.has(t.order_id)) continue;
    seen.add(t.order_id);
    out.push(t);
  }
  return out;
}

export function mapsLink(lat: number | null, lng: number | null, address: string): string {
  if (lat !== null && lng !== null) {
    return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

/** Rupees typed by the rider to paise; null when it is not a positive amount. */
export function rupeesToPaise(input: string): number | null {
  const n = Number(input.trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

export const NO_SHOW_REASONS = [
  'Customer is not answering',
  'Customer refused the order',
  'Address not found',
  'Nobody at the address',
] as const;
