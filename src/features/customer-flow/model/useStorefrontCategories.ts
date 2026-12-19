import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { isSupabaseConfigured, getSupabaseClient } from '@/shared/lib/supabase';
import { categoriesFromRows, type CategoryRow, type StorefrontCategory } from './storefrontCategories';

/**
 * Exactly the categories the admin has enabled. There is no built-in list: if the admin
 * has none (or disables them all), the customer sees none.
 */
const NONE: readonly StorefrontCategory[] = [];

export function useStorefrontCategories(): readonly StorefrontCategory[] {
  const query = useQuery({
    queryKey: ['storefront', 'categories'],
    enabled: isSupabaseConfigured(),
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await getSupabaseClient()
        .from('categories')
        .select('name, slug, image_url, match_terms')
        .is('parent_id', null)
        .eq('is_active', true)
        .order('sort_order');
      if (error) throw error;
      return (data ?? []) as CategoryRow[];
    },
  });
  const rows = query.data;
  return useMemo(
    () => (query.isError || !rows ? NONE : categoriesFromRows(rows)),
    [query.isError, rows],
  );
}
