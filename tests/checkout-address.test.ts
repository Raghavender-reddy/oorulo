import { describe, expect, it } from 'vitest';
import {
  BuyerAddressSchema,
  CreateBuyerAddressInputSchema,
} from '@/entities/order';

describe('saved address with receiver', () => {
  it('accepts receiver details on a saved address', () => {
    const parsed = CreateBuyerAddressInputSchema.safeParse({
      label: 'For Amma',
      addressLine: '4-12, Main Road',
      phone: '+919848011101',
      receiverName: 'Amma',
      receiverPhone: '+919848011101',
      isDefault: false,
    });
    expect(parsed.success).toBe(true);
  });

  it('reads receiver fields from the database row', () => {
    const parsed = BuyerAddressSchema.safeParse({
      id: '11111111-1111-4111-8111-111111111111',
      user_id: '22222222-2222-4222-8222-222222222222',
      label: 'Home',
      address_line: '4-12, Main Road',
      phone: '+919848011101',
      is_default: true,
      receiver_name: null,
      receiver_phone: null,
    });
    expect(parsed.success).toBe(true);
  });
});
