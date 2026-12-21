import { describe, expect, it } from 'vitest';
import { doorPayState, isSignalLost, telHref } from '@/pages/OrdersPage/model/delivery';

const base = { status: 'OUT_FOR_DELIVERY' as const, payment_method: 'COD' as const, payment_status: 'UNPAID' as const };

describe('delivery tracking', () => {
  it('flags a rider signal that is too old', () => {
    const now = Date.parse('2026-12-19T10:10:00Z');
    expect(isSignalLost('2026-12-19T10:09:30Z', now, 90)).toBe(false);
    expect(isSignalLost('2026-12-19T10:07:00Z', now, 90)).toBe(true);
    expect(isSignalLost(null, now, 90)).toBe(false);
  });

  it('shows the pay panel only on the way and until paid', () => {
    expect(doorPayState({ ...base, status: 'CONFIRMED' }, [])).toBe('hidden');
    expect(doorPayState({ ...base, payment_status: 'PAID' }, [])).toBe('hidden');
    expect(doorPayState(base, [])).toBe('cash');
    expect(doorPayState({ ...base, payment_method: 'UPI_INTENT' }, [])).toBe('upi');
  });

  it('offers cash after a failed UPI attempt', () => {
    const failed = [{ method: 'UPI_DOOR', status: 'FAILED', created_at: '2026-12-19T10:00:00Z' }];
    expect(doorPayState({ ...base, payment_method: 'UPI_INTENT' }, failed)).toBe('upi_failed');
  });

  it('builds a safe tel link', () => {
    expect(telHref('+91 81212 41389')).toBe('tel:+918121241389');
    expect(telHref('12')).toBeNull();
    expect(telHref(null)).toBeNull();
  });
});
