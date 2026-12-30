import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { ListingSchema, type NearbyListing } from '@/entities/listing';
import type { Shop } from '@/entities/shop';
import type { Town } from '@/entities/town';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import { toNearbyListing, useStorefront } from './useStorefront';

export type RestaurantShop = Shop & {
  readonly is_hub?: boolean;
  readonly opens_at?: string | null;
  readonly closes_at?: string | null;
};

export type PartnerService = 'food' | 'pharmacy' | 'electronics' | 'home_services';

export const PARTNER_LABEL: Record<PartnerService, string> = {
  food: 'Restaurants',
  pharmacy: 'Pharmacy',
  electronics: 'Electronics',
  home_services: 'Home Services',
};

/** Which service a partner shop belongs to, read from its category. */
export function partnerServiceOf(shop: Pick<Shop, 'category'>): PartnerService {
  const category = (shop.category ?? '').toLowerCase();
  if (category.includes('pharmacy')) return 'pharmacy';
  if (category.includes('electronic')) return 'electronics';
  if (category.includes('home service')) return 'home_services';
  return 'food';
}

export interface FoodRestaurant {
  readonly service: PartnerService;
  readonly shop: RestaurantShop;
  readonly dishes: readonly NearbyListing[];
  readonly open: boolean;
  /** Why it is closed, for example "Opens at 11:00 AM"; null when open. */
  readonly closedNote: string | null;
}

function hm(value: string | null | undefined, fallback: string): string {
  return (value ?? fallback).slice(0, 5);
}

function label(value: string): string {
  const [h = '0', m = '00'] = value.split(':');
  const hour = Number(h);
  return `${hour % 12 === 0 ? 12 : hour % 12}:${m.padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
}

/** Open means: the restaurant's own switch is on and it is inside its opening hours (IST). */
export function restaurantStatus(
  shop: RestaurantShop,
  now: Date = new Date(),
): { readonly open: boolean; readonly closedNote: string | null } {
  const start = hm(shop.opens_at, '00:00');
  const end = hm(shop.closes_at, '23:59');
  const current = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);

  if (!shop.is_open) {
    return { open: false, closedNote: 'Closed right now' };
  }
  if (current < start) {
    return { open: false, closedNote: `Opens at ${label(start)}` };
  }
  if (current > end) {
    return { open: false, closedNote: `Opens tomorrow at ${label(start)}` };
  }
  return { open: true, closedNote: null };
}

const NON_VEG_RE = /\b(chicken|mutton|fish|prawn|prawns|egg|eggs|beef|pork|keema|non[\s-]?veg|kodi|natukodi|royyalu|chapala|meka)\b/i;

export type DietaryType = 'VEG' | 'NON_VEG' | 'EGG';

/**
 * Returns the explicit server-verified dietary classification when present.
 * Returns null if untagged so the UI NEVER falsely badges an untagged regional dish as green VEG.
 */
export function dishDietaryType(
  item: Pick<NearbyListing, 'title' | 'category' | 'description'> & { readonly dietary_type?: string | null },
): DietaryType | null {
  const raw = item.dietary_type?.trim().toUpperCase();
  if (raw === 'VEG' || raw === 'NON_VEG' || raw === 'EGG') {
    return raw;
  }
  return null;
}

export function isNonVegDish(
  item: Pick<NearbyListing, 'title' | 'category' | 'description'> & { readonly dietary_type?: string | null },
): boolean {
  const explicit = dishDietaryType(item);
  if (explicit === 'NON_VEG' || explicit === 'EGG') return true;
  if (explicit === 'VEG') return false;
  return NON_VEG_RE.test(`${item.title} ${item.category} ${item.description ?? ''}`);
}

/**
 * Restaurants of one town and their dishes, read from the tables that exist: shops (partner
 * restaurants, not the hub) and listings. Opening or closing a restaurant in the database
 * reaches the screen live (realtime, with a 30 second refresh as backup).
 * When a town has no partner restaurant yet, the hub's own kitchen dishes are shown as one kitchen.
 */
export function useFoodCatalog(town: Town) {
  const configured = isSupabaseConfigured();
  const queryClient = useQueryClient();
  const store = useStorefront(town);

  const shopsQuery = useQuery({
    queryKey: ['food-restaurants', town.id],
    enabled: configured,
    staleTime: 15_000,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await getSupabaseClient()
        .from('shops')
        .select('*')
        .eq('town_id', town.id)
        .eq('is_hub', false)
        .is('deleted_at', null)
        .or(
          'category.ilike.%restaurant%,category.ilike.%food%,category.ilike.%kitchen%,category.ilike.%pharmacy%,category.ilike.%electronic%,category.ilike.%home service%',
        )
        .order('name', { ascending: true });
      if (error) {
        throw error;
      }
      return (data ?? []) as RestaurantShop[];
    },
  });

  const shops = shopsQuery.data ?? [];
  const shopIds = shops.map((shop) => shop.id);

  const dishesQuery = useQuery({
    queryKey: ['food-dishes', town.id, shopIds.join(',')],
    enabled: configured && shopIds.length > 0,
    staleTime: 15_000,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await getSupabaseClient()
        .from('listings')
        .select('*')
        .in('shop_id', shopIds)
        .is('deleted_at', null)
        .order('title', { ascending: true });
      if (error) {
        throw error;
      }
      const byShop = new Map(shops.map((shop) => [shop.id, shop]));
      const dishes: NearbyListing[] = [];
      for (const row of data ?? []) {
        const parsed = ListingSchema.safeParse(row);
        const shop = parsed.success ? byShop.get(parsed.data.shop_id) : undefined;
        if (parsed.success && shop) {
          dishes.push(toNearbyListing(parsed.data, shop));
        }
      }
      return dishes;
    },
  });

  useEffect(() => {
    if (!configured) {
      return;
    }
    const client = getSupabaseClient();
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ['food-restaurants', town.id] });
      void queryClient.invalidateQueries({ queryKey: ['food-dishes', town.id] });
    };
    const channel = client
      .channel(`food-${town.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shops', filter: `town_id=eq.${town.id}` }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'listings', filter: `town_id=eq.${town.id}` }, refresh)
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [configured, queryClient, town.id]);

  const allDishes = dishesQuery.data ?? [];
  const everyShop: FoodRestaurant[] = shops.map((shop) => ({
    service: partnerServiceOf(shop),
    shop,
    dishes: allDishes.filter((dish) => dish.shop_id === shop.id),
    ...restaurantStatus(shop),
  }));

  const restaurants = everyShop.filter((entry) => entry.service === 'food');
  const partners = everyShop.filter((entry) => entry.service !== 'food');

  // No partner restaurant yet: the hub's own kitchen is the one restaurant.
  if (restaurants.length === 0 && store.hub && store.food.length > 0) {
    const hubShop = store.hub as RestaurantShop;
    restaurants.push({ service: 'food', shop: hubShop, dishes: store.food, ...restaurantStatus(hubShop) });
  }

  restaurants.sort((a, b) => Number(b.open) - Number(a.open) || a.shop.name.localeCompare(b.shop.name));

  return {
    restaurants,
    partners,
    all: [...restaurants, ...partners],
    isLoading: configured && (shopsQuery.isLoading || dishesQuery.isLoading || store.isLoading),
    error: shopsQuery.error instanceof Error ? shopsQuery.error.message : null,
  };
}
