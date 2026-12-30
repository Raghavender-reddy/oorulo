import { useQuery } from '@tanstack/react-query';
import type { CartItem } from '@/features/cart';
import { applyOffer, useLiveOffers, type LiveOffer } from '@/features/offers';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import { restaurantStatus, type RestaurantShop } from './useFoodCatalog';

export type LineStatus =
  | 'ok'
  | 'price_changed'
  | 'stock_changed'
  | 'unavailable'
  | 'restaurant_closed';

export interface LineCheck {
  readonly listingId: string;
  readonly status: LineStatus;
  readonly newPricePaise?: number;
  readonly availableQty?: number;
  readonly note?: string;
}

interface ListingRow {
  readonly id: string;
  readonly price_paise: number;
  readonly category?: string | null;
  readonly stock_qty: number;
  readonly is_available: boolean;
  readonly deleted_at: string | null;
}

/** A line is food when it was added from a partner restaurant. */
export function isFoodLine(item: CartItem): boolean {
  return item.serviceSlug === 'food';
}

/**
 * Pure rule used by the cart screen: compares a cart line with the current listing row
 * (and the restaurant's current status for food lines).
 */
export function checkLine(
  item: CartItem,
  row: ListingRow | undefined,
  restaurant: RestaurantShop | undefined,
  now: Date = new Date(),
): LineCheck {
  if (isFoodLine(item) && restaurant) {
    const status = restaurantStatus(restaurant, now);
    if (!status.open) {
      return {
        listingId: item.listingId,
        status: 'restaurant_closed',
        note: `${restaurant.name} is closed. ${status.closedNote ?? ''}`.trim(),
      };
    }
  }
  if (!row || row.deleted_at !== null || !row.is_available) {
    return { listingId: item.listingId, status: 'unavailable', note: 'No longer available' };
  }
  if (item.listingType === 'PRODUCT' && row.stock_qty <= 0) {
    return { listingId: item.listingId, status: 'unavailable', note: 'Out of stock now' };
  }
  if (item.listingType === 'PRODUCT' && row.stock_qty < item.qty) {
    return {
      listingId: item.listingId,
      status: 'stock_changed',
      availableQty: row.stock_qty,
      newPricePaise: row.price_paise !== item.pricePaise ? row.price_paise : undefined,
      note: `Only ${row.stock_qty} left`,
    };
  }
  if (row.price_paise !== item.pricePaise) {
    return {
      listingId: item.listingId,
      status: 'price_changed',
      newPricePaise: row.price_paise,
    };
  }
  return { listingId: item.listingId, status: 'ok' };
}

/**
 * Re-checks every cart line against the current listings (one query) and, for food lines,
 * the restaurants' open or closed state (one more query). Runs each time the cart opens.
 */
function withOffer(row: ListingRow | undefined, offers: readonly LiveOffer[]): ListingRow | undefined {
  if (!row) return row;
  const priced = applyOffer({ id: row.id, category: row.category ?? '', price_paise: row.price_paise, mrp_paise: null }, offers);
  return { ...row, price_paise: priced.price_paise };
}

export function useCartCheck(items: readonly CartItem[], townId?: string) {
  const configured = isSupabaseConfigured();
  const offers = useLiveOffers(townId);
  const ids = items.map((item) => item.listingId).sort();
  const foodShopIds = [
    ...new Set(items.filter(isFoodLine).map((item) => item.shopId).filter((id): id is string => !!id)),
  ].sort();

  const query = useQuery({
    queryKey: ['cart-check', ids.join(','), foodShopIds.join(',')],
    enabled: configured && ids.length > 0,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: 30_000,
    queryFn: async () => {
      const client = getSupabaseClient();
      const listingReq = client
        .from('listings')
        .select('id, price_paise, category, stock_qty, is_available, deleted_at')
        .in('id', ids);
      const shopReq =
        foodShopIds.length > 0
          ? client.from('shops').select('*').in('id', foodShopIds)
          : Promise.resolve({ data: [] as unknown[], error: null });
      const [listings, shops] = await Promise.all([listingReq, shopReq]);
      if (listings.error) {
        throw listings.error;
      }
      if (shops.error) {
        throw shops.error;
      }
      return {
        rows: new Map((listings.data as ListingRow[]).map((row) => [row.id, row])),
        shops: new Map((shops.data as RestaurantShop[]).map((shop) => [shop.id, shop])),
      };
    },
  });

  const checks = new Map<string, LineCheck>();
  if (query.data) {
    for (const item of items) {
      checks.set(
        item.listingId,
        checkLine(item, withOffer(query.data.rows.get(item.listingId), offers), item.shopId ? query.data.shops.get(item.shopId) : undefined),
      );
    }
  }
  return { checks, isChecking: configured && query.isLoading };
}
