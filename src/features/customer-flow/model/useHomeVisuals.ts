import { useQuery } from '@tanstack/react-query';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';

export interface HomeVisuals {
  readonly grocery: string | null;
  readonly food: string | null;
  readonly hero: string | null;
}

const NONE: HomeVisuals = { grocery: null, food: null, hero: null };

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** Pictures the admin chose for the Home screen. Anything not set stays null (built-in picture). */
export function useHomeVisuals(): HomeVisuals {
  const query = useQuery({
    queryKey: ['home-visuals'],
    enabled: isSupabaseConfigured(),
    staleTime: 60_000,
    queryFn: async (): Promise<HomeVisuals> => {
      const { data, error } = await getSupabaseClient().rpc('get_home_visuals');
      if (error || !data || typeof data !== 'object') return NONE;
      const row = data as Record<string, unknown>;
      return {
        grocery: text(row.home_grocery_image_url),
        food: text(row.home_food_image_url),
        hero: text(row.home_hero_image_url),
      };
    },
  });
  return query.data ?? NONE;
}
