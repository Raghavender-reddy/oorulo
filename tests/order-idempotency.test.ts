import { describe, expect, it } from 'vitest';
import { CreateOrderV3InputSchema } from '@/entities/order';

const base = {
  townId: '11111111-1111-4111-8111-111111111111',
  items: [{ listing_id: '22222222-2222-4222-8222-222222222222', qty: 1 }],
  paymentMethod: 'COD' as const,
  deliveryAddress: '4-12, Main Road',
  buyerPhone: '+919848011101',
  deviceLat: null,
  deviceLng: null,
  deviceAccuracyM: null,
  dropLat: 16.5,
  dropLng: 77.5,
};

describe('order request key', () => {
  it('accepts a uuid key and no key', () => {
    expect(
      CreateOrderV3InputSchema.safeParse({
        ...base,
        idempotencyKey: '33333333-3333-4333-8333-333333333333',
      }).success,
    ).toBe(true);
    expect(CreateOrderV3InputSchema.safeParse(base).success).toBe(true);
  });
  it('rejects a key that is not a uuid', () => {
    expect(CreateOrderV3InputSchema.safeParse({ ...base, idempotencyKey: 'abc' }).success).toBe(false);
  });
});
