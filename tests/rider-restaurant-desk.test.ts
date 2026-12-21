import { describe, expect, it } from 'vitest';
import {
  countdownLabel,
  kitchenStep,
  secondsLeft,
} from '@/features/restaurant-desk/restaurantDesk';
import {
  mapsLink,
  rupeesToPaise,
  stageOf,
  uniqueOrders,
  type RiderTask,
} from '@/pages/workspaces/rider/riderDesk';

describe('rider desk helpers', () => {
  it('moves from pickup to drop', () => {
    expect(stageOf('ASSIGNED')).toBe('pickup');
    expect(stageOf('IN_TRANSIT')).toBe('drop');
  });
  it('parses rupees to paise', () => {
    expect(rupeesToPaise('246.5')).toBe(24650);
    expect(rupeesToPaise('abc')).toBeNull();
    expect(rupeesToPaise('0')).toBeNull();
  });
  it('builds map links', () => {
    expect(mapsLink(16.5, 77.5, 'x')).toContain('destination=16.5,77.5');
    expect(mapsLink(null, null, 'A B')).toContain('A%20B');
  });
  it('shows one card per order', () => {
    const t = { order_id: 'o1' } as RiderTask;
    expect(uniqueOrders([t, t, { order_id: 'o2' } as RiderTask])).toHaveLength(2);
  });
});

describe('kitchen helpers', () => {
  it('counts down and never goes negative', () => {
    const now = Date.now();
    expect(secondsLeft(new Date(now + 30_000).toISOString(), now)).toBe(30);
    expect(secondsLeft(new Date(now - 5_000).toISOString(), now)).toBe(0);
    expect(secondsLeft(null, now)).toBe(0);
  });
  it('formats the countdown', () => {
    expect(countdownLabel(125)).toBe('2:05');
  });
  it('maps statuses to steps', () => {
    expect(kitchenStep('PENDING')).toBe('answer');
    expect(kitchenStep('PREPARING')).toBe('preparing');
    expect(kitchenStep('READY_FOR_PICKUP')).toBe('ready');
  });
});
