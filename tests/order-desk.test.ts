import { describe, expect, it } from 'vitest';
import { allPacked, canReject, deskTabOf, liveItems, nextStep } from '@/pages/workspaces/admin-orders/orderDesk';

const items = [
  { id: 'a', title_snapshot: 'Rice', qty: 1, line_total_paise: 100 },
  { id: 'b', title_snapshot: 'Dal', qty: 2, line_total_paise: 200, is_removed: true },
  { id: 'c', title_snapshot: 'Oil', qty: 1, line_total_paise: 300 },
];

describe('admin order desk', () => {
  it('sorts orders into New, Active and Done', () => {
    expect(deskTabOf('PENDING')).toBe('new');
    expect(deskTabOf('CONFIRMED')).toBe('active');
    expect(deskTabOf('OUT_FOR_DELIVERY')).toBe('active');
    expect(deskTabOf('DELIVERED')).toBe('done');
    expect(deskTabOf('CANCELLED')).toBe('done');
  });

  it('walks new to packed to assigned', () => {
    expect(nextStep('PENDING')).toBe('confirm');
    expect(nextStep('CONFIRMED')).toBe('pack');
    expect(nextStep('PREPARING')).toBe('assign');
    expect(nextStep('OUT_FOR_DELIVERY')).toBeNull();
  });

  it('only rejects before the order leaves', () => {
    expect(canReject('PENDING')).toBe(true);
    expect(canReject('PREPARING')).toBe(true);
    expect(canReject('OUT_FOR_DELIVERY')).toBe(false);
  });

  it('ignores missing items when checking that everything is packed', () => {
    expect(liveItems(items).map((i) => i.id)).toEqual(['a', 'c']);
    expect(allPacked(items, new Set(['a']))).toBe(false);
    expect(allPacked(items, new Set(['a', 'c']))).toBe(true);
    expect(allPacked([], new Set())).toBe(false);
  });
});
