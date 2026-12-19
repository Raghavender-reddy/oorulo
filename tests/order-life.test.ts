import { describe, expect, it } from 'vitest';
import {
  canCancel,
  cancelFailure,
  delayMinutes,
  orderPhase,
  refundNote,
} from '@/pages/OrdersPage/model/orderLife';

describe('order life', () => {
  it('cancel only while waiting for the shop', () => {
    expect(canCancel('PENDING')).toBe(true);
    expect(canCancel('CONFIRMED')).toBe(false);
    expect(canCancel('OUT_FOR_DELIVERY')).toBe(false);
  });

  it('unknown statuses get a neutral tag', () => {
    const p = orderPhase('READY_FOR_PICKUP');
    expect(p.tone).toBe('neutral');
    expect(p.label).toBe('Ready for pickup');
  });

  it('maps the server refusal after confirmation to the late screen', () => {
    expect(cancelFailure({ code: 'P0013', message: 'x' })).toBe('late');
    expect(cancelFailure({ message: 'This order is already confirmed.' })).toBe('late');
    expect(cancelFailure({ code: 'P0004' })).toBe('missing');
    expect(cancelFailure({ code: '500' })).toBe('other');
  });

  it('computes delay from the estimate or the clock', () => {
    const placed = new Date('2026-12-19T10:00:00Z');
    const at = (min: number) => placed.getTime() + min * 60000;
    const o = { status: 'CONFIRMED' as const, created_at: placed.toISOString() };
    expect(delayMinutes(o, null, at(30))).toBe(0);
    expect(delayMinutes(o, null, at(60))).toBe(15);
    expect(delayMinutes(o, -7, at(10))).toBe(7);
    expect(delayMinutes({ ...o, status: 'DELIVERED' }, -7, at(90))).toBe(0);
  });

  it('refund note depends on payment', () => {
    expect(refundNote({ payment_status: 'PAID' })).toMatch(/return the money/);
    expect(refundNote({ payment_status: 'UNPAID' })).toMatch(/nothing to refund/);
  });
});
