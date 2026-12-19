import { useQuery } from '@tanstack/react-query';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import type { LiveOffer } from './offerMath';

/** Offers that are live right now. An empty list when none, or when the server has no offers yet. */
export function useLiveOffers(townId?: string | null) {
  const configured = isSupabaseConfigured();
  const query = useQuery({
    queryKey: ['live-offers', townId ?? 'all'],
    enabled: configured,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await getSupabaseClient().rpc('live_offers', { p_town_id: townId ?? null });
      if (error) return [] as LiveOffer[];
      return (data ?? []) as LiveOffer[];
    },
  });
  return query.data ?? [];
}
