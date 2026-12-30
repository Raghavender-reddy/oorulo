import { describe, expect, it } from 'vitest';
import { computeCartTotals, itemsOfKind, useCartStore, type CartShopMeta } from '@/features/cart/model/cartStore';
import { DEFAULT_PLATFORM_CONFIG, isWithinServiceHoursIst } from '@/shared/lib/platformConfig';

const GROCERY_SHOP: CartShopMeta = {
  id: 'shop-grocery-warehouse',
  townId: 'a1000000-0000-4000-8000-000000000004',
  name: 'Mana Oori Mart',
  slug: 'mana-oori-mart',
  minOrderPaise: 20000,
  deliveryFeePaise: 2000,
  freeDeliveryAbovePaise: 0,
  phoneWhatsapp: '919876543210',
  upiId: null,
};

const RESTAURANT_A: CartShopMeta = {
  id: 'shop-rest-a',
  townId: 'a1000000-0000-4000-8000-000000000004',
  name: 'Makthal Spice Kitchen',
  slug: 'makthal-spice-kitchen',
  minOrderPaise: 20000,
  deliveryFeePaise: 2000,
  freeDeliveryAbovePaise: 0,
  phoneWhatsapp: '919876543211',
  upiId: null,
};

const RESTAURANT_B: CartShopMeta = {
  id: 'shop-rest-b',
  townId: 'a1000000-0000-4000-8000-000000000004',
  name: 'Deccan Biryani House',
  slug: 'deccan-biryani-house',
  minOrderPaise: 20000,
  deliveryFeePaise: 2000,
  freeDeliveryAbovePaise: 0,
  phoneWhatsapp: '919876543212',
  upiId: null,
};

describe('Phase 1 PRD Rules: separate grocery and restaurant carts & Platform Config', () => {
  it('keeps grocery and one partner restaurant as separate carts that are never priced together', () => {
    const store = useCartStore.getState();
    store.clearCart();

    const r1 = store.addItem(GROCERY_SHOP, {
      listingId: 'g-1',
      serviceSlug: 'grocery',
      title: 'Sona Masoori Rice 5kg',
      listingType: 'PRODUCT',
      pricePaise: 15000,
      unitLabel: '5 kg',
      stockQty: 10,
      imageUrl: null,
    });
    expect(r1.status).toBe('added');

    const r2 = store.addItem(RESTAURANT_A, {
      listingId: 'f-1',
      serviceSlug: 'food',
      shopId: RESTAURANT_A.id,
      shopName: RESTAURANT_A.name,
      title: 'Chicken Biryani',
      listingType: 'PRODUCT',
      pricePaise: 18000,
      unitLabel: '1 plate',
      stockQty: 15,
      imageUrl: null,
    });
    expect(r2.status).toBe('added');

    // Different restaurant still triggers shop_conflict
    const r3 = store.addItem(RESTAURANT_B, {
      listingId: 'f-2',
      serviceSlug: 'food',
      shopId: RESTAURANT_B.id,
      shopName: RESTAURANT_B.name,
      title: 'Mutton Biryani',
      listingType: 'PRODUCT',
      pricePaise: 22000,
      unitLabel: '1 plate',
      stockQty: 10,
      imageUrl: null,
    });
    expect(r3.status).toBe('shop_conflict');

    const current = useCartStore.getState();
    // Each kind is priced and checked out on its own: no combined total, no shared delivery fee.
    const grocery = computeCartTotals(itemsOfKind(current.items, 'grocery'), current.shop, DEFAULT_PLATFORM_CONFIG);
    const food = computeCartTotals(itemsOfKind(current.items, 'food'), current.shop, DEFAULT_PLATFORM_CONFIG);
    expect(grocery.subtotalPaise).toBe(15000);
    expect(food.subtotalPaise).toBe(18000);
  });

  it('keeps grocery and restaurant carts independent and checks out one kind at a time', () => {
    const store = useCartStore.getState();
    store.clearCart();
    const grocery = {
      listingId: 'g-1', serviceSlug: 'grocery', title: 'Rice', listingType: 'PRODUCT' as const,
      pricePaise: 15000, unitLabel: '5 kg', stockQty: 10, imageUrl: null,
    };
    const dish = (id: string, shop: CartShopMeta) => ({
      listingId: id, serviceSlug: 'food', shopId: shop.id, shopName: shop.name, title: id,
      listingType: 'PRODUCT' as const, pricePaise: 18000, unitLabel: '1 plate', stockQty: 9, imageUrl: null,
    });
    store.addItem(GROCERY_SHOP, grocery);
    store.addItem(RESTAURANT_A, dish('f-1', RESTAURANT_A));

    // Switching restaurant replaces only the restaurant cart.
    useCartStore.getState().replaceCartWithItem(RESTAURANT_B, dish('f-2', RESTAURANT_B));
    let rows = useCartStore.getState().items;
    expect(itemsOfKind(rows, 'grocery').map((i) => i.listingId)).toEqual(['g-1']);
    expect(itemsOfKind(rows, 'food').map((i) => i.listingId)).toEqual(['f-2']);

    // Placing the restaurant order leaves groceries in the cart.
    useCartStore.getState().clearKind('food');
    rows = useCartStore.getState().items;
    expect(rows.map((i) => i.listingId)).toEqual(['g-1']);
    expect(useCartStore.getState().shop).not.toBeNull();
    useCartStore.getState().clearKind('grocery');
    expect(useCartStore.getState().shop).toBeNull();
  });

  it('enforces 7:00 AM to 7:00 PM IST operating hours', () => {
    // 10:00 AM IST = 04:30 UTC
    const openUtc = new Date('2026-12-12T04:30:00.000Z');
    // 08:30 PM IST = 15:00 UTC
    const closedUtc = new Date('2026-12-12T15:00:00.000Z');

    expect(isWithinServiceHoursIst(DEFAULT_PLATFORM_CONFIG, openUtc)).toBe(true);
    expect(isWithinServiceHoursIst(DEFAULT_PLATFORM_CONFIG, closedUtc)).toBe(false);
  });
});
