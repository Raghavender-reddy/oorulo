import { describe, expect, it } from 'vitest';
import { computeBill, type CartItem, type CartShopMeta } from '@/features/cart';
import type { LiveOffer } from '@/features/offers';

const baseShop: CartShopMeta = {
  id: 'shop-1',
  townId: 'town-1',
  name: 'Oorulo Makthal',
  slug: 'oorulo-makthal',
  minOrderPaise: 20000,
  deliveryFeePaise: 2000,
  freeDeliveryAbovePaise: 0, // Must NOT shadow townFreeDeliveryAbovePaise!
  phoneWhatsapp: '919999999999',
  upiId: null,
};

const makeItem = (overrides: Partial<CartItem> = {}): CartItem => ({
  listingId: 'list-1',
  serviceSlug: 'grocery',
  shopId: 'shop-1',
  shopName: 'Oorulo Makthal',
  title: 'Sona Masoori Rice',
  listingType: 'PRODUCT',
  pricePaise: 30000,
  unitLabel: '5 kg',
  stockQty: 10,
  imageUrl: null,
  qty: 1,
  ...overrides,
});

const makeOffer = (overrides: Partial<LiveOffer> = {}): LiveOffer => ({
  id: 'offer-1',
  kind: 'CART_AMOUNT',
  title: 'Festive ₹50 off',
  value: 5000,
  min_cart_paise: 20000,
  image_url: null,
  link_url: null,
  sort_order: 0,
  listing_ids: [],
  category_terms: [],
  stackable: false,
  ...overrides,
});

describe('computeBill (single source of truth)', () => {
  it('uses town free-delivery threshold when shop freeDeliveryAbovePaise is 0', () => {
    const bill = computeBill({
      items: [makeItem({ pricePaise: 50000 })],
      shop: baseShop,
      platformConfig: { deliveryFeePaise: 2000, minOrderPaise: 20000 },
      townFreeDeliveryAbovePaise: 49900,
    });
    expect(bill.freeDeliveryThresholdPaise).toBe(49900);
    expect(bill.freeDeliveryUnlocked).toBe(true);
    expect(bill.deliveryFeePaise).toBe(0);
    expect(bill.totalPaise).toBe(50000);
  });

  it('prefers shop free-delivery threshold when > 0', () => {
    const bill = computeBill({
      items: [makeItem({ pricePaise: 50000 })],
      shop: { ...baseShop, freeDeliveryAbovePaise: 60000 },
      platformConfig: { deliveryFeePaise: 2000, minOrderPaise: 20000 },
      townFreeDeliveryAbovePaise: 49900,
    });
    expect(bill.freeDeliveryThresholdPaise).toBe(60000);
    expect(bill.freeDeliveryUnlocked).toBe(false);
    expect(bill.deliveryFeePaise).toBe(2000);
    expect(bill.remainingForFreeDeliveryPaise).toBe(10000);
  });

  it('picks MAX(coupon, offer) when offers are not stackable', () => {
    const bill = computeBill({
      items: [makeItem({ pricePaise: 30000 })],
      shop: baseShop,
      platformConfig: { deliveryFeePaise: 2000, minOrderPaise: 20000 },
      couponDiscountPaise: 4000,
      liveOffers: [makeOffer({ value: 5000, stackable: false })],
    });
    expect(bill.stackedDiscounts).toBe(false);
    expect(bill.appliedDiscountPaise).toBe(5000);
    expect(bill.totalPaise).toBe(27000);
  });

  it('stacks coupon and offer when a live offer sets stackable=true', () => {
    const bill = computeBill({
      items: [makeItem({ pricePaise: 30000 })],
      shop: baseShop,
      platformConfig: { deliveryFeePaise: 2000, minOrderPaise: 20000 },
      couponDiscountPaise: 4000,
      liveOffers: [makeOffer({ value: 5000, stackable: true })],
    });
    expect(bill.stackedDiscounts).toBe(true);
    expect(bill.appliedDiscountPaise).toBe(9000);
    expect(bill.totalPaise).toBe(23000);
  });

  it('never drops below delivery fee when discounts exceed subtotal', () => {
    const bill = computeBill({
      items: [makeItem({ pricePaise: 10000 })],
      shop: baseShop,
      platformConfig: { deliveryFeePaise: 2000, minOrderPaise: 20000 },
      couponDiscountPaise: 50000,
      liveOffers: [makeOffer({ value: 50000, min_cart_paise: 0, stackable: true })],
    });
    expect(bill.appliedDiscountPaise).toBe(10000);
    expect(bill.totalPaise).toBe(2000);
    expect(bill.minOrderMet).toBe(false);
    expect(bill.shortfallPaise).toBe(10000);
  });
});
