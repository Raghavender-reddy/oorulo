import { describe, expect, it } from 'vitest';
import { isNonVegDish, restaurantStatus, type RestaurantShop } from '@/features/customer-flow/model/useFoodCatalog';

const shop = (over: Partial<RestaurantShop>) =>
  ({ is_open: true, opens_at: '10:00:00', closes_at: '22:00:00', ...over }) as RestaurantShop;

// 12:00 IST = 06:30 UTC
const noon = new Date('2026-12-18T06:30:00Z');
// 08:00 IST = 02:30 UTC
const early = new Date('2026-12-18T02:30:00Z');
// 23:00 IST = 17:30 UTC
const late = new Date('2026-12-18T17:30:00Z');

describe('restaurant open / closed', () => {
  it('is open inside hours when the switch is on', () => {
    expect(restaurantStatus(shop({}), noon)).toEqual({ open: true, closedNote: null });
  });
  it('is closed when the restaurant switch is off', () => {
    expect(restaurantStatus(shop({ is_open: false }), noon).open).toBe(false);
  });
  it('says when it opens', () => {
    expect(restaurantStatus(shop({}), early).closedNote).toBe('Opens at 10:00 AM');
    expect(restaurantStatus(shop({}), late).closedNote).toBe('Opens tomorrow at 10:00 AM');
  });
});

describe('veg marker', () => {
  it('marks meat and egg dishes as non-veg', () => {
    expect(isNonVegDish({ title: 'Chicken Biryani', category: 'Biryani', description: null })).toBe(true);
    expect(isNonVegDish({ title: 'Paneer Dosa', category: 'Dosa', description: null })).toBe(false);
  });
});
