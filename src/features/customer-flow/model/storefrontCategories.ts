import type { NearbyListing } from '@/entities/listing';

export interface StorefrontCategory {
  readonly id: string;
  readonly label: string;
  readonly imageUrl: string;
  readonly match: readonly string[];
}

export function matchesStorefrontCategory(
  item: NearbyListing,
  categoryId: string,
  categories: readonly StorefrontCategory[],
): boolean {
  if (categoryId === 'all') {
    return true;
  }
  const category = categories.find((row) => row.id === categoryId);
  if (!category) {
    return true;
  }
  const itemCategory = item.category.trim().toLowerCase();
  if (
    itemCategory === category.label.trim().toLowerCase() ||
    itemCategory === category.id.trim().toLowerCase()
  ) {
    return true;
  }
  const haystack = `${item.title} ${item.category} ${item.description ?? ''}`.toLowerCase();
  return category.match.some((term) => haystack.includes(term));
}

export const ALL_CATEGORY_IMAGE = '/images/grocery/cat-fruits-veggies.webp';

export interface CategoryRow {
  readonly name: string;
  readonly slug: string;
  readonly image_url: string | null;
  readonly match_terms: readonly string[] | null;
}

/**
 * Turns rows from the categories table into storefront categories. A category with no
 * match words still works: it matches items whose text contains its own name.
 */
export function categoriesFromRows(rows: readonly CategoryRow[]): readonly StorefrontCategory[] {
  return rows.map((row) => {
    const terms = (row.match_terms ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean);
    const fallback = row.name.trim().toLowerCase();
    return {
      id: row.slug,
      label: row.name,
      imageUrl: row.image_url || ALL_CATEGORY_IMAGE,
      match: terms.length > 0 ? terms : [fallback],
    };
  });
}
