export type OfferKind = 'PERCENT_OFF' | 'AMOUNT_OFF' | 'CART_PERCENT' | 'CART_AMOUNT' | 'BANNER';

export interface LiveOffer {
  readonly id: string;
  readonly kind: OfferKind;
  readonly title: string;
  readonly value: number;
  readonly min_cart_paise: number;
  readonly image_url: string | null;
  readonly link_url: string | null;
  readonly sort_order: number;
  readonly listing_ids: readonly string[];
  readonly category_terms: readonly string[];
  readonly stackable?: boolean;
}

interface PricedListing {
  readonly id: string;
  readonly category: string;
  readonly price_paise: number;
  readonly mrp_paise: number | null;
}

/** Same rounding as the server: percent rounds down, an amount never goes below zero price. */
export function unitDiscountPaise(offer: LiveOffer, pricePaise: number): number {
  if (offer.kind === 'PERCENT_OFF') {
    const pct = Math.min(Math.max(offer.value, 0), 100);
    return Math.floor((pricePaise * pct) / 100);
  }
  if (offer.kind === 'AMOUNT_OFF') return Math.min(Math.max(offer.value, 0), pricePaise);
  return 0;
}

function covers(offer: LiveOffer, listing: PricedListing): boolean {
  if (offer.kind !== 'PERCENT_OFF' && offer.kind !== 'AMOUNT_OFF') return false;
  return (
    offer.listing_ids.includes(listing.id) ||
    offer.category_terms.includes(listing.category.trim().toLowerCase())
  );
}

/** The listing with the best live offer applied. The old price becomes the struck-out price. */
export function applyOffer<T extends PricedListing>(listing: T, offers: readonly LiveOffer[]): T {
  let best = 0;
  for (const o of offers) {
    if (covers(o, listing)) best = Math.max(best, unitDiscountPaise(o, listing.price_paise));
  }
  if (best <= 0) return listing;
  return {
    ...listing,
    price_paise: listing.price_paise - best,
    mrp_paise: Math.max(listing.mrp_paise ?? 0, listing.price_paise),
  };
}

/** Best cart offer for a subtotal that already has item offers taken off. */
export function cartDiscountPaise(subtotalPaise: number, offers: readonly LiveOffer[]): number {
  let best = 0;
  for (const o of offers) {
    if (o.kind !== 'CART_PERCENT' && o.kind !== 'CART_AMOUNT') continue;
    if (subtotalPaise < o.min_cart_paise) continue;
    const d =
      o.kind === 'CART_PERCENT'
        ? Math.floor((subtotalPaise * Math.min(Math.max(o.value, 0), 100)) / 100)
        : Math.min(Math.max(o.value, 0), subtotalPaise);
    best = Math.max(best, d);
  }
  return best;
}

export function bannerOffers(offers: readonly LiveOffer[]): LiveOffer[] {
  return offers.filter((o) => o.kind === 'BANNER' && o.image_url);
}

export function offerSummary(o: { kind: OfferKind; value: number; min_cart_paise?: number }): string {
  const rs = (p: number) => `Rs ${p / 100}`;
  switch (o.kind) {
    case 'PERCENT_OFF':
      return `${o.value}% off`;
    case 'AMOUNT_OFF':
      return `${rs(o.value)} off`;
    case 'CART_PERCENT':
      return `${o.value}% off the cart${o.min_cart_paise ? ` above ${rs(o.min_cart_paise)}` : ''}`;
    case 'CART_AMOUNT':
      return `${rs(o.value)} off the cart${o.min_cart_paise ? ` above ${rs(o.min_cart_paise)}` : ''}`;
    default:
      return 'Banner';
  }
}

export function conflictTitle(code: string | undefined, message: string | undefined): string | null {
  if (code !== 'P0030' && !message?.includes('OFFER_CONFLICT')) return null;
  const m = /OFFER_CONFLICT:\s*(.*)$/.exec(message ?? '');
  return m?.[1]?.trim() || 'another offer';
}
