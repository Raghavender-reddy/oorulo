import { cartDiscountPaise, type LiveOffer } from '@/features/offers/offerMath';
import { DEFAULT_PLATFORM_CONFIG, type PlatformConfig } from '@/shared/lib/platformConfig';
import type { CartItem, CartShopMeta } from './cartStore';

export interface BillInput {
  readonly items: readonly CartItem[];
  readonly shop: CartShopMeta | null;
  readonly platformConfig?: Pick<PlatformConfig, 'deliveryFeePaise' | 'minOrderPaise'>;
  readonly townFreeDeliveryAbovePaise?: number;
  readonly couponDiscountPaise?: number;
  readonly liveOffers?: readonly LiveOffer[];
}

export interface BillSummary {
  readonly itemCount: number;
  readonly subtotalPaise: number;
  readonly deliveryFeePaise: number;
  readonly freeDeliveryThresholdPaise: number;
  readonly freeDeliveryUnlocked: boolean;
  readonly remainingForFreeDeliveryPaise: number;
  readonly offerDiscountPaise: number;
  readonly couponDiscountPaise: number;
  readonly appliedDiscountPaise: number;
  readonly totalPaise: number;
  readonly minOrderPaise: number;
  readonly minOrderMet: boolean;
  readonly shortfallPaise: number;
  readonly hasServiceItem: boolean;
  readonly stackedDiscounts: boolean;
}

/**
 * Single source of truth for cart & checkout payable totals.
 * Mirrors supabase/migrations/047_audit_p0_remediation.sql (create_order_v5):
 *   - Shop freeDeliveryAbovePaise > 0 overrides town threshold (0 never shadows town!).
 *   - Non-stackable offers pick MAX(coupon, offer) instead of blindly summing both.
 */
export function computeBill(input: BillInput): BillSummary {
  const {
    items,
    shop,
    platformConfig = DEFAULT_PLATFORM_CONFIG,
    townFreeDeliveryAbovePaise = 0,
    couponDiscountPaise: rawCoupon = 0,
    liveOffers = [],
  } = input;

  const itemCount = items.reduce((sum, item) => sum + item.qty, 0);
  const subtotalPaise = items.reduce((sum, item) => sum + item.pricePaise * item.qty, 0);
  const hasServiceItem = items.some((item) => item.listingType === 'SERVICE');
  const minOrderPaise = Math.max(0, platformConfig.minOrderPaise);

  const freeDeliveryThresholdPaise =
    shop?.freeDeliveryAbovePaise && shop.freeDeliveryAbovePaise > 0
      ? shop.freeDeliveryAbovePaise
      : Math.max(0, townFreeDeliveryAbovePaise);

  if (!shop || items.length === 0) {
    return {
      itemCount: 0,
      subtotalPaise: 0,
      deliveryFeePaise: 0,
      freeDeliveryThresholdPaise,
      freeDeliveryUnlocked: false,
      remainingForFreeDeliveryPaise: freeDeliveryThresholdPaise,
      offerDiscountPaise: 0,
      couponDiscountPaise: 0,
      appliedDiscountPaise: 0,
      totalPaise: 0,
      minOrderPaise,
      minOrderMet: true,
      shortfallPaise: 0,
      hasServiceItem: false,
      stackedDiscounts: false,
    };
  }

  const freeDeliveryUnlocked =
    freeDeliveryThresholdPaise > 0 && subtotalPaise >= freeDeliveryThresholdPaise;
  const deliveryFeePaise = freeDeliveryUnlocked ? 0 : Math.max(0, platformConfig.deliveryFeePaise);
  const remainingForFreeDeliveryPaise =
    freeDeliveryThresholdPaise > 0 ? Math.max(0, freeDeliveryThresholdPaise - subtotalPaise) : 0;

  const offerDiscountPaise = Math.min(
    Math.max(0, cartDiscountPaise(subtotalPaise, liveOffers)),
    subtotalPaise,
  );
  const couponDiscountPaise = Math.min(Math.max(0, rawCoupon), subtotalPaise);
  const hasStackableOffer = liveOffers.some((o) => o.stackable === true);

  let appliedDiscountPaise: number;
  let stackedDiscounts = false;
  if (couponDiscountPaise > 0 && offerDiscountPaise > 0 && !hasStackableOffer) {
    appliedDiscountPaise = Math.min(Math.max(couponDiscountPaise, offerDiscountPaise), subtotalPaise);
  } else {
    appliedDiscountPaise = Math.min(couponDiscountPaise + offerDiscountPaise, subtotalPaise);
    stackedDiscounts = couponDiscountPaise > 0 && offerDiscountPaise > 0;
  }

  const totalPaise = Math.max(0, subtotalPaise - appliedDiscountPaise) + deliveryFeePaise;
  const shortfallPaise = Math.max(0, minOrderPaise - subtotalPaise);

  return {
    itemCount,
    subtotalPaise,
    deliveryFeePaise,
    freeDeliveryThresholdPaise,
    freeDeliveryUnlocked,
    remainingForFreeDeliveryPaise,
    offerDiscountPaise,
    couponDiscountPaise,
    appliedDiscountPaise,
    totalPaise,
    minOrderPaise,
    minOrderMet: subtotalPaise >= minOrderPaise,
    shortfallPaise,
    hasServiceItem,
    stackedDiscounts,
  };
}
