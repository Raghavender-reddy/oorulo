import { useQuery } from '@tanstack/react-query';
import type { NearbyListing } from '@/entities/listing';
import type { Shop } from '@/entities/shop';
import type { Town } from '@/entities/town';
import { buildTemplateListings } from '@/shared/lib/templateGroceries';
import {
  formatServiceHoursRange,
  formatTimeLabel,
  usePlatformConfig,
} from '@/shared/lib/platformConfig';
import { isSupabaseConfigured, getSupabaseClient } from '@/shared/lib/supabase';
import { listingRepository } from '@/shared/config/container';

export interface StorefrontData {
  readonly hub: Shop | null;
  readonly listings: readonly NearbyListing[];
  readonly grocery: readonly NearbyListing[];
  readonly food: readonly NearbyListing[];
  readonly savings: readonly NearbyListing[];
  readonly isLoading: boolean;
  readonly error: string | null;
  readonly deliveryFeePaise: number;
  readonly minOrderPaise: number;
  readonly opensAtLabel: string;
  readonly closesAtLabel: string;
  readonly hoursLabel: string;
}

const FOOD_CATEGORY_RE = /(food|restaurant|biryani|tiffin|cafe|dosa|meal|snack)/i;

export function isFoodListing(listing: NearbyListing): boolean {
  return FOOD_CATEGORY_RE.test(listing.category) || FOOD_CATEGORY_RE.test(listing.title);
}

function mergeById(live: readonly NearbyListing[], template: readonly NearbyListing[]) {
  const seenTitles = new Set(live.map((item) => item.title.trim().toLowerCase()));
  return [
    ...live,
    ...template.filter((item) => !seenTitles.has(item.title.trim().toLowerCase())),
  ];
}

/**
 * Loads the town hub and its catalogue once for every customer screen.
 * Live Supabase rows win; the bundled template catalogue is only used when the
 * app runs without Supabase (local demo mode).
 */
export function useStorefront(town: Town): StorefrontData {
  const configured = isSupabaseConfigured();
  const platformConfig = usePlatformConfig();

  const hubQuery = useQuery({
    queryKey: ['hub-shop', town.id],
    staleTime: 1000 * 60,
    enabled: configured,
    queryFn: async () => {
      const client = getSupabaseClient();
      const { data, error } = await client
        .from('shops')
        .select('*')
        .eq('town_id', town.id)
        .eq('is_hub', true)
        .is('deleted_at', null)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as Shop | null;
    },
  });

  const hub = hubQuery.data ?? null;

  const listingsQuery = useQuery({
    queryKey: ['storefront-listings', town.id, hub?.id],
    staleTime: 1000 * 30,
    enabled: configured,
    queryFn: async () => {
      const res = await listingRepository.getNearbyListings({
        townId: town.id,
        radiusMeters: 10000,
        limit: 200,
      });
      if (!res.ok) {
        throw res.error;
      }
      return res.value.items;
    },
  });

  const live = (listingsQuery.data ?? []).filter(
    (item) => !hub || item.shop_id === hub.id,
  );
  const template = buildTemplateListings(town, hub);
  const listings = configured && hub ? live : mergeById(live, template);

  const grocery = listings.filter((item) => !isFoodListing(item));
  const food = listings.filter(isFoodListing);
  const savings = [...listings]
    .filter((item) => item.mrp_paise !== null && item.mrp_paise > item.price_paise)
    .sort((a, b) => {
      const aOff = (a.mrp_paise ?? 0) - a.price_paise;
      const bOff = (b.mrp_paise ?? 0) - b.price_paise;
      return bOff - aOff;
    });

  const opensAt = hub?.opens_at ?? platformConfig.serviceStartIst;
  const closesAt = hub?.closes_at ?? platformConfig.serviceEndIst;

  return {
    hub,
    listings,
    grocery,
    food,
    savings,
    isLoading: configured && (hubQuery.isLoading || listingsQuery.isLoading),
    error:
      hubQuery.error instanceof Error
        ? hubQuery.error.message
        : listingsQuery.error instanceof Error
          ? listingsQuery.error.message
          : null,
    deliveryFeePaise: hub?.delivery_fee_paise ?? platformConfig.deliveryFeePaise,
    minOrderPaise: hub?.min_order_paise ?? platformConfig.minOrderPaise,
    opensAtLabel: formatTimeLabel(opensAt),
    closesAtLabel: formatTimeLabel(closesAt),
    hoursLabel: formatServiceHoursRange(opensAt, closesAt),
  };
}
