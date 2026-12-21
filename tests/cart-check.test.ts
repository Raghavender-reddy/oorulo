import { describe, expect, it } from 'vitest';
import type { CartItem } from '@/features/cart';
import { checkLine } from '@/features/customer-flow/model/useCartCheck';
import type { RestaurantShop } from '@/features/customer-flow/model/useFoodCatalog';
import { computeCartTotals } from '@/features/cart';

const item = (over: Partial<CartItem> = {}): CartItem => ({
  listingId: 'l1',
  title: 'Rice 1kg',
  listingType: 'PRODUCT',
  pricePaise: 6000,
  unitLabel: '1 kg',
  stockQty: 10,
  imageUrl: null,
  qty: 2,
  ...over,
});
const row = (over = {}) => ({
  id: 'l1',
  price_paise: 6000,
  stock_qty: 10,
  is_available: true,
  deleted_at: null,
  ...over,
});

describe('cart line check', () => {
  it('is ok when nothing changed', () => {
    expect(checkLine(item(), row(), undefined).status).toBe('ok');
  });
  it('reports a new price', () => {
    const c = checkLine(item(), row({ price_paise: 6500 }), undefined);
    expect(c.status).toBe('price_changed');
    expect(c.newPricePaise).toBe(6500);
  });
  it('reports less stock than in the cart', () => {
    const c = checkLine(item({ qty: 5 }), row({ stock_qty: 3 }), undefined);
    expect(c.status).toBe('stock_changed');
    expect(c.availableQty).toBe(3);
  });
  it('flags a missing or out-of-stock item as unavailable', () => {
    expect(checkLine(item(), undefined, undefined).status).toBe('unavailable');
    expect(checkLine(item(), row({ stock_qty: 0 }), undefined).status).toBe('unavailable');
  });
  it('flags a dish from a closed restaurant', () => {
    const shop = { id: 's1', name: 'Spice Hub', is_open: false } as RestaurantShop;
    const c = checkLine(item({ serviceSlug: 'food', shopId: 's1' }), row(), shop);
    expect(c.status).toBe('restaurant_closed');
  });
});

describe('cart totals', () => {
  const shop = {
    id: 's',
    townId: 't',
    name: 'Hub',
    slug: 'hub',
    minOrderPaise: 0,
    deliveryFeePaise: 0,
    freeDeliveryAbovePaise: 0,
    phoneWhatsapp: '9999999999',
    upiId: null,
  };
  it('uses the configured flat fee and minimum', () => {
    const t = computeCartTotals([item({ pricePaise: 5000, qty: 4 })], shop, {
      deliveryFeePaise: 2000,
      minOrderPaise: 20000,
    });
    expect(t.subtotalPaise).toBe(20000);
    expect(t.totalPaise).toBe(22000);
    expect(t.minOrderMet).toBe(true);
  });
  it('rejects a cart under the minimum', () => {
    const t = computeCartTotals([item({ pricePaise: 5000, qty: 3 })], shop, {
      deliveryFeePaise: 2000,
      minOrderPaise: 20000,
    });
    expect(t.minOrderMet).toBe(false);
  });
});
