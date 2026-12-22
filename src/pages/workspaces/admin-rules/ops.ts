export interface RiderRow {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly vehicle_type: string;
  readonly vehicle_number: string | null;
  readonly is_active: boolean;
  readonly is_available: boolean;
  readonly blocked_reason: string | null;
  readonly open_runs: number;
  readonly user_id: string;
}

export interface CashRow {
  readonly partner_id: string;
  readonly name: string;
  readonly expected_paise: number;
  readonly handed_over_paise: number;
  readonly shortfall_paise: number;
  readonly status: 'PENDING' | 'SETTLED' | 'SHORTFALL_OPEN';
  readonly notes: string | null;
}

export interface TicketRow {
  readonly ticket_id: string;
  readonly ticket_number: string;
  readonly order_id: string | null;
  readonly order_number: string | null;
  readonly order_total_paise: number | null;
  readonly order_paid: boolean | null;
  readonly category: string;
  readonly subject: string;
  readonly status: string;
  readonly priority: string;
  readonly created_at: string;
  readonly customer_name: string | null;
  readonly first_message: string | null;
}

export function rupeesToPaise(input: string): number | null {
  const n = Number(input.trim());
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

export function contactLooksValid(input: string): boolean {
  const v = input.trim();
  if (v.includes('@')) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  return v.replace(/\D/g, '').length >= 10;
}

/** Day totals across riders. */
export function cashTotals(rows: readonly CashRow[]) {
  return rows.reduce(
    (t, r) => ({
      expected: t.expected + r.expected_paise,
      handed: t.handed + r.handed_over_paise,
      open: t.open + (r.status === 'SETTLED' ? 0 : Math.max(0, r.shortfall_paise)),
    }),
    { expected: 0, handed: 0, open: 0 },
  );
}

export type RefundCheck = { ok: true; paise: number | null } | { ok: false; message: string };

/** A refund is optional; when given it must be above zero and not above the order total. */
export function checkRefund(input: string, orderTotalPaise: number | null): RefundCheck {
  if (!input.trim()) return { ok: true, paise: null };
  const paise = rupeesToPaise(input);
  if (paise === null || paise === 0) return { ok: false, message: 'Enter a refund amount above zero, or leave it empty.' };
  if (orderTotalPaise === null) return { ok: false, message: 'This problem has no order, so there is nothing to refund.' };
  if (paise > orderTotalPaise) return { ok: false, message: 'The refund cannot be more than the order total.' };
  return { ok: true, paise };
}

export function todayIst(now = new Date()): string {
  return new Date(now.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

export function rpcProblem(e: { message: string; code?: string }): string {
  if (e.code === '42501') return 'You do not have permission to do this.';
  const m = /(RIDER_NOT_FOUND|RIDER_EXISTS|REFUND_TOO_HIGH):\s*(.*)$/.exec(e.message);
  return m?.[2] ? m[2] : e.message;
}

/** Password the admin hands over: easy to read out loud (no 0/O, 1/l/I). */
export function generatePassword(length = 8): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (n) => chars[n % chars.length]).join('');
}

export function phoneLooksValid(value: string): boolean {
  return value.replace(/\D/g, '').length >= 10;
}

export function passwordLooksValid(value: string): boolean {
  return value.length >= 6;
}
