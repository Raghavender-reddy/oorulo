import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Listing, ListingType } from '@/entities/listing';
import { DEFAULT_PLATFORM_CONFIG, type PlatformConfig } from '@/shared/lib/platformConfig';

export interface CartShopMeta {
  readonly id: string;
  readonly townId: string;
  readonly name: string;
  readonly slug: string;
  readonly minOrderPaise: number;
  readonly deliveryFeePaise: number;
  readonly freeDeliveryAbovePaise: number;
  readonly phoneWhatsapp: string;
  readonly upiId: string | null;
}

export interface CartItem {
  readonly listingId: string;
  readonly variantId?: string;
  readonly sku?: string;
  readonly serviceSlug?: string;
  readonly shopId?: string;
  readonly shopName?: string;
  readonly taxBps?: number;
  readonly title: string;
  readonly listingType: ListingType;
  readonly pricePaise: number;
  readonly unitLabel: string;
  readonly stockQty: number;
  readonly imageUrl: string | null;
  readonly qty: number;
  readonly unavailable?: boolean;
}

/** Two independent carts live in one store: groceries from the hub, and one restaurant's food. */
export type CartKind = 'grocery' | 'food';

export function cartKindOf(item: Pick<CartItem, 'serviceSlug'>): CartKind {
  return item.serviceSlug === 'food' ? 'food' : 'grocery';
}

export function itemsOfKind(items: readonly CartItem[], kind: CartKind): CartItem[] {
  return items.filter((item) => cartKindOf(item) === kind);
}

export type AddToCartOutcome =
  | { readonly status: 'added' }
  | { readonly status: 'shop_conflict'; readonly existingShopName: string }
  | { readonly status: 'stock_limit'; readonly maxQty: number };

interface CartStoreState {
  readonly shop: CartShopMeta | null;
  readonly items: readonly CartItem[];
  readonly couponCode: string | null;
  readonly couponDiscountPaise: number;
  readonly isDrawerOpen: boolean;
  /** Which of the two carts the checkout is placing now. Not persisted. */
  readonly checkoutKind: CartKind;
  setCheckoutKind: (kind: CartKind) => void;
  /** Empty one cart and leave the other alone (after its order is placed). */
  clearKind: (kind: CartKind) => void;
  setDrawerOpen: (open: boolean) => void;
  applyCoupon: (code: string, discountPaise: number) => void;
  clearCoupon: () => void;
  addItem: (shop: CartShopMeta, item: Omit<CartItem, 'qty'>, qty?: number) => AddToCartOutcome;
  replaceCartWithItem: (shop: CartShopMeta, item: Omit<CartItem, 'qty'>, qty?: number) => void;
  updateQty: (listingId: string, qty: number) => void;
  removeItem: (listingId: string) => void;
  reconcileWithListings: (listings: readonly Listing[]) => string[];
  /** Take the current price and stock of one line (after the customer accepts a change). */
  syncLine: (listingId: string, patch: { pricePaise?: number; stockQty?: number }) => void;
  clearCart: () => void;
}

export interface FulfillmentGroupSummary {
  readonly serviceSlug: string;
  readonly itemCount: number;
  readonly subtotalPaise: number;
}

export function computeMultiCategoryCartSummary(
  items: readonly CartItem[],
  shop: CartShopMeta | null,
  couponDiscountPaise = 0,
): {
  readonly itemCount: number;
  readonly subtotalPaise: number;
  readonly taxPaise: number;
  readonly discountPaise: number;
  readonly deliveryFeePaise: number;
  readonly totalPaise: number;
  readonly fulfillmentGroups: readonly FulfillmentGroupSummary[];
} {
  const base = computeCartTotals(items, shop);
  const taxPaise = items.reduce((sum, item) => {
    const bps = item.taxBps ?? 0;
    return sum + Math.round((item.pricePaise * item.qty * bps) / 10000);
  }, 0);
  const discountPaise = Math.min(Math.max(0, couponDiscountPaise), base.subtotalPaise);

  const groupMap = new Map<string, { itemCount: number; subtotalPaise: number }>();
  for (const item of items) {
    const slug = item.serviceSlug ?? (item.listingType === 'SERVICE' ? 'home_services' : 'grocery');
    const prev = groupMap.get(slug) ?? { itemCount: 0, subtotalPaise: 0 };
    groupMap.set(slug, {
      itemCount: prev.itemCount + item.qty,
      subtotalPaise: prev.subtotalPaise + item.pricePaise * item.qty,
    });
  }

  const fulfillmentGroups: FulfillmentGroupSummary[] = Array.from(groupMap.entries()).map(
    ([serviceSlug, g]) => ({
      serviceSlug,
      itemCount: g.itemCount,
      subtotalPaise: g.subtotalPaise,
    }),
  );

  return {
    itemCount: base.itemCount,
    subtotalPaise: base.subtotalPaise,
    taxPaise,
    discountPaise,
    deliveryFeePaise: base.deliveryFeePaise,
    totalPaise: Math.max(0, base.subtotalPaise + taxPaise + base.deliveryFeePaise - discountPaise),
    fulfillmentGroups,
  };
}

export function computeCartTotals(
  items: readonly CartItem[],
  shop: CartShopMeta | null,
  config: Pick<PlatformConfig, 'deliveryFeePaise' | 'minOrderPaise'> = DEFAULT_PLATFORM_CONFIG,
): {
  readonly itemCount: number;
  readonly subtotalPaise: number;
  readonly deliveryFeePaise: number;
  readonly totalPaise: number;
  readonly minOrderMet: boolean;
  readonly hasServiceItem: boolean;
} {
  const itemCount = items.reduce((sum, item) => sum + item.qty, 0);
  const subtotalPaise = items.reduce((sum, item) => sum + item.pricePaise * item.qty, 0);
  const hasServiceItem = items.some((item) => item.listingType === 'SERVICE');

  if (!shop || items.length === 0) {
    return {
      itemCount: 0,
      subtotalPaise: 0,
      deliveryFeePaise: 0,
      totalPaise: 0,
      minOrderMet: true,
      hasServiceItem: false,
    };
  }

  // Flat Rs 20 (2000 paise) charged once per order even across 2-leg Grocery + Food carts,
  // but a shop's free-delivery threshold still waives it.
  const deliveryFeePaise =
    shop.freeDeliveryAbovePaise > 0 && subtotalPaise >= shop.freeDeliveryAbovePaise
      ? 0
      : config.deliveryFeePaise;
  const minOrderPaise = config.minOrderPaise;

  return {
    itemCount,
    subtotalPaise,
    deliveryFeePaise,
    totalPaise: subtotalPaise + deliveryFeePaise,
    minOrderMet: subtotalPaise >= minOrderPaise,
    hasServiceItem,
  };
}

export const useCartStore = create<CartStoreState>()(
  persist(
    (set, get) => ({
      shop: null,
      items: [],
      couponCode: null,
      couponDiscountPaise: 0,
      isDrawerOpen: false,
      checkoutKind: 'grocery',
      setCheckoutKind: (kind) => set({ checkoutKind: kind }),
      clearKind: (kind) => {
        const left = get().items.filter((item) => cartKindOf(item) !== kind);
        set({
          items: left,
          shop: left.length === 0 ? null : get().shop,
          ...(left.length === 0 ? { couponCode: null, couponDiscountPaise: 0 } : {}),
        });
      },
      setDrawerOpen: (open) => set({ isDrawerOpen: open }),
      applyCoupon: (code, discountPaise) =>
        set({ couponCode: code.trim().toUpperCase(), couponDiscountPaise: Math.max(0, discountPaise) }),
      clearCoupon: () => set({ couponCode: null, couponDiscountPaise: 0 }),
      addItem: (shop, item, qty = 1) => {
        const state = get();
        const incomingService = item.serviceSlug ?? (item.listingType === 'SERVICE' ? 'home_services' : 'grocery');
        const incomingShopId = item.shopId ?? shop.id;

        // Allow mixing Oorulo Grocery Warehouse + Partner Restaurant Food in the same cart.
        // Only prompt if adding food from a different restaurant than an existing food leg.
        // Non-food (grocery/retail/service) items must still all come from a single shop.
        if (state.items.length > 0) {
          // Never mix items from two different towns in one cart.
          if (state.shop?.townId && shop.townId && state.shop.townId !== shop.townId) {
            return {
              status: 'shop_conflict',
              existingShopName: state.shop.name || 'another town',
            };
          }
          if (incomingService === 'food') {
            const existingFood = state.items.find(
              (i) => (i.serviceSlug ?? 'grocery') === 'food' && (i.shopId ?? state.shop?.id) !== incomingShopId,
            );
            if (existingFood) {
              return {
                status: 'shop_conflict',
                existingShopName: existingFood.shopName ?? state.shop?.name ?? 'another restaurant',
              };
            }
          } else {
            const existingOtherShop = state.items.find((i) => {
              const itemService =
                i.serviceSlug ?? (i.listingType === 'SERVICE' ? 'home_services' : 'grocery');
              if (itemService === 'food') {
                return false;
              }
              return (i.shopId ?? state.shop?.id) !== incomingShopId;
            });
            if (existingOtherShop) {
              return {
                status: 'shop_conflict',
                existingShopName: existingOtherShop.shopName ?? state.shop?.name ?? 'another shop',
              };
            }
          }
        }

        const existing = state.items.find((i) => i.listingId === item.listingId);
        const nextQty = (existing?.qty ?? 0) + qty;
        if (item.listingType === 'PRODUCT' && nextQty > item.stockQty) {
          return { status: 'stock_limit', maxQty: item.stockQty };
        }

        const enrichedItem: CartItem = {
          ...item,
          serviceSlug: incomingService,
          shopId: incomingShopId,
          shopName: item.shopName ?? shop.name,
          qty,
        };

        const nextItems = existing
          ? state.items.map((i) => (i.listingId === item.listingId ? { ...i, qty: nextQty } : i))
          : [...state.items, enrichedItem];

        set({ shop: state.shop ?? shop, items: nextItems });
        return { status: 'added' };
      },
      replaceCartWithItem: (shop, item, qty = 1) => {
        if (item.listingType === 'PRODUCT' && item.stockQty <= 0) {
          return;
        }
        const cappedQty =
          item.listingType === 'PRODUCT' ? Math.min(Math.max(1, qty), item.stockQty) : qty;
        // Switching restaurant replaces only the restaurant cart; groceries stay.
        const kind = cartKindOf(item);
        const keep = get().items.filter((row) => cartKindOf(row) !== kind);
        const incomingService = item.serviceSlug ?? (item.listingType === 'SERVICE' ? 'home_services' : 'grocery');
        set({
          shop: keep.length === 0 ? shop : (get().shop ?? shop),
          items: [
            ...keep,
            { ...item, serviceSlug: incomingService, shopId: item.shopId ?? shop.id, shopName: item.shopName ?? shop.name, qty: cappedQty },
          ],
        });
      },
      updateQty: (listingId, qty) => {
        const state = get();
        if (qty <= 0) {
          const filtered = state.items.filter((i) => i.listingId !== listingId);
          set({
            items: filtered,
            shop: filtered.length === 0 ? null : state.shop,
            ...(filtered.length === 0 ? { couponCode: null, couponDiscountPaise: 0 } : {}),
          });
          return;
        }

        const nextItems = state.items.map((i) => {
          if (i.listingId !== listingId) {
            return i;
          }
          const capped = i.listingType === 'PRODUCT' ? Math.min(qty, i.stockQty) : qty;
          return { ...i, qty: capped };
        });
        set({ items: nextItems });
      },
      syncLine: (listingId, patch) => {
        const state = get();
        set({
          items: state.items.map((i) => {
            if (i.listingId !== listingId) {
              return i;
            }
            const stockQty = patch.stockQty ?? i.stockQty;
            const outOfStock = i.listingType === 'PRODUCT' && stockQty <= 0;
            const qty =
              i.listingType === 'PRODUCT' && !outOfStock ? Math.min(i.qty, stockQty) : i.qty;
            return {
              ...i,
              pricePaise: patch.pricePaise ?? i.pricePaise,
              stockQty,
              qty,
              unavailable: outOfStock ? true : i.unavailable,
            };
          }),
        });
      },
      removeItem: (listingId) => {
        const state = get();
        const filtered = state.items.filter((i) => i.listingId !== listingId);
        set({
          items: filtered,
          shop: filtered.length === 0 ? null : state.shop,
          ...(filtered.length === 0 ? { couponCode: null, couponDiscountPaise: 0 } : {}),
        });
      },
      reconcileWithListings: (listings) => {
        const state = get();
        if (state.items.length === 0) {
          return [];
        }

        const byId = new Map(listings.map((l) => [l.id, l]));
        const shopIds = new Set(listings.map((l) => l.shop_id));
        const warnings: string[] = [];
        let changed = false;

        const nextItems = state.items.map((item) => {
          if (item.listingId.startsWith('template-')) {
            return item;
          }
          // Skip items that belong to a different shop (e.g. partner restaurant food
          // when rechecking against the grocery hub catalog).
          if (item.shopId && shopIds.size > 0 && !shopIds.has(item.shopId)) {
            return item;
          }
          const live = byId.get(item.listingId);
          if (!live) {
            if (!item.unavailable) {
              changed = true;
            }
            warnings.push(`${item.title} is no longer listed in this store.`);
            return { ...item, unavailable: true, stockQty: 0 };
          }

          const isUnavailable =
            !live.is_available || (live.listing_type === 'PRODUCT' && live.stock_qty <= 0);

          let nextQty = item.qty;
          if (!isUnavailable && live.listing_type === 'PRODUCT' && item.qty > live.stock_qty) {
            nextQty = live.stock_qty;
            warnings.push(
              `${live.title} quantity adjusted to ${live.stock_qty} (remaining stock).`,
            );
          }
          if (isUnavailable) {
            warnings.push(`${live.title} is currently out of stock.`);
          }
          if (live.price_paise !== item.pricePaise) {
            warnings.push(`${live.title} price updated.`);
          }

          if (
            live.price_paise !== item.pricePaise ||
            live.stock_qty !== item.stockQty ||
            live.title !== item.title ||
            live.unit_label !== item.unitLabel ||
            nextQty !== item.qty ||
            Boolean(item.unavailable) !== isUnavailable
          ) {
            changed = true;
          }

          return {
            ...item,
            title: live.title,
            pricePaise: live.price_paise,
            unitLabel: live.unit_label,
            stockQty: live.stock_qty,
            qty: nextQty,
            unavailable: isUnavailable,
          };
        });

        if (changed) {
          set({ items: nextItems });
        }
        return warnings;
      },
      clearCart: () => set({ shop: null, items: [], couponCode: null, couponDiscountPaise: 0 }),
    }),
    {
      name: 'oorulo-cart-storage',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        shop: state.shop,
        items: state.items,
        couponCode: state.couponCode,
        couponDiscountPaise: state.couponDiscountPaise,
        checkoutKind: state.checkoutKind,
      }),
    },
  ),
);

if (typeof window !== 'undefined') {
  window.addEventListener('manaoori:signout', () => {
    useCartStore.setState({
      shop: null,
      items: [],
      couponCode: null,
      couponDiscountPaise: 0,
      isDrawerOpen: false,
    });
  });
}
