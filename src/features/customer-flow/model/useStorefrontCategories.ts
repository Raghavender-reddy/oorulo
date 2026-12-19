import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { isSupabaseConfigured, getSupabaseClient } from '@/shared/lib/supabase';
import {
  categoriesFromRows,
  STOREFRONT_CATEGORIES,
  type CategoryRow,
  type StorefrontCategory,
} from './storefrontCategories';

/**
 * Categories the admin manages. Until the categories table has rows (or when it cannot
 * be read) the built-in list is used, so the storefront never ends up empty.
 */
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
    () => (query.isError || !rows || rows.length === 0 ? STOREFRONT_CATEGORIES : categoriesFromRows(rows)),
    [query.isError, rows],
  );
}
