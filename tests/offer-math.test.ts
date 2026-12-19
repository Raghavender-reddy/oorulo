import { describe, expect, it } from 'vitest';
import { applyOffer, bannerOffers, cartDiscountPaise, conflictTitle, type LiveOffer } from '@/features/offers/offerMath';

const base = { image_url: null, link_url: null, sort_order: 0, min_cart_paise: 0, listing_ids: [], category_terms: [] };
const pct: LiveOffer = { ...base, id: 'o1', kind: 'PERCENT_OFF', title: 'p', value: 10, listing_ids: ['l1'] };
const amt: LiveOffer = { ...base, id: 'o2', kind: 'AMOUNT_OFF', title: 'a', value: 500, category_terms: ['rice'] };
const listing = { id: 'l1', category: 'Rice', price_paise: 10000, mrp_paise: null };

describe('offer math', () => {
  it('takes the best offer and keeps the old price as MRP', () => {
    const out = applyOffer(listing, [pct, amt]);
    expect(out.price_paise).toBe(9500);
    expect(out.mrp_paise).toBe(10000);
  });
  it('rounds percent down like the server', () => {
    expect(applyOffer({ ...listing, price_paise: 999 }, [pct]).price_paise).toBe(900);
  });
  it('leaves other products alone', () => {
    expect(applyOffer({ ...listing, id: 'x', category: 'Oil' }, [pct, amt])).toEqual({ ...listing, id: 'x', category: 'Oil' });
  });
  it('never goes below zero', () => {
    const big: LiveOffer = { ...amt, value: 99999 };
    expect(applyOffer(listing, [big]).price_paise).toBe(0);
  });
  it('applies a cart offer only above the minimum', () => {
    const cart: LiveOffer = { ...base, id: 'c', kind: 'CART_AMOUNT', title: 'c', value: 5000, min_cart_paise: 30000 };
    expect(cartDiscountPaise(29999, [cart])).toBe(0);
    expect(cartDiscountPaise(30000, [cart])).toBe(5000);
  });
  it('lists banners with pictures only', () => {
    expect(bannerOffers([pct, { ...base, id: 'b', kind: 'BANNER', title: 'b', value: 0, image_url: '/x.png' }])).toHaveLength(1);
  });
  it('reads a clash message', () => {
    expect(conflictTitle('P0030', 'OFFER_CONFLICT: Diwali rice')).toBe('Diwali rice');
    expect(conflictTitle('42501', 'x')).toBeNull();
  });
});
