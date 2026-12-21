import { useQuery } from '@tanstack/react-query';
import type { Listing, NearbyListing } from '@/entities/listing';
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
import { applyOffer, useLiveOffers } from '@/features/offers';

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

const FOOD_CATEGORY_RE = /(food|restaurant|biryani|tiffin|cafe|dosa|meal)/i;

export function isFoodListing(listing: NearbyListing): boolean {
  return FOOD_CATEGORY_RE.test(listing.category) || FOOD_CATEGORY_RE.test(listing.title);
}

/** A hub listing in the shape every customer screen already uses. */
export function toNearbyListing(listing: Listing, hub: Shop & { is_hub?: boolean }): NearbyListing {
  return {
    ...listing,
    shop_name: hub.name,
    shop_slug: hub.slug,
    shop_kind: hub.shop_kind,
    shop_category: hub.category,
    shop_phone_whatsapp: hub.phone_whatsapp,
    shop_upi_id: hub.upi_id,
    shop_address_line: hub.address_line,
    shop_landmark: hub.landmark,
    shop_delivery_radius_meters: hub.delivery_radius_meters,
    shop_min_order_paise: hub.min_order_paise,
    shop_delivery_fee_paise: hub.delivery_fee_paise ?? 2000,
    shop_is_open: hub.is_open,
    shop_is_verified: hub.is_verified,
    shop_avg_rating: hub.avg_rating ?? 0,
    shop_review_count: hub.review_count ?? 0,
    shop_lat: hub.lat,
    shop_lng: hub.lng,
    distance_km: 0,
    shop_is_hub: hub.is_hub,
  };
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
    staleTime: 1000 * 20,
    refetchInterval: 1000 * 30,
    enabled: configured,
    queryFn: async () => {
      const client = getSupabaseClient();
      const { data, error } = await client
        .from('shops')
        .select('*')
        .eq('town_id', town.id)
        .eq('is_hub', true)
        .is('deleted_at', null)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as Shop | null;
    },
  });

  const hub = hubQuery.data ?? null;
  const offers = useLiveOffers(town.id);

  // Each town has its own hub. A customer sees only the items of their own town's hub, read
  // straight from that hub's listings (no nearby-shop search, no distance rules).
  const listingsQuery = useQuery({
    queryKey: ['storefront-listings', town.id, hub?.id],
    staleTime: 1000 * 5,
    enabled: configured && hub !== null,
    queryFn: async () => {
      if (!hub) {
        return [] as NearbyListing[];
      }
      const res = await listingRepository.listShopListings(hub.id);
      if (!res.ok) {
        throw res.error;
      }
      return res.value.map((listing) => toNearbyListing(listing, hub));
    },
  });

  // Live offers lower the price here once, so every screen and the cart show the same number.
  const live = hub ? (listingsQuery.data ?? []).map((item) => applyOffer(item, offers)) : [];
  const template = buildTemplateListings(town, hub);
  // The bundled template catalogue is demo data. It is only used when the app runs without
  // Supabase; a configured (live) app never shows it, so nobody can put fake items in a cart.
  const listings = configured ? live : mergeById(live, template);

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
