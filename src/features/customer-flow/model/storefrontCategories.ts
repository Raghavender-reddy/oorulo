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
  readonly id?: string;
  readonly parent_id?: string | null;
  readonly name: string;
  readonly slug: string;
  readonly image_url: string | null;
  readonly match_terms: readonly string[] | null;
}

/**
 * Turns rows from the categories table into top-level storefront categories.
 * Child sub-categories fold their names and match words into their root parent
 * so items saved in sub-categories still surface under the parent tab.
 */
export function categoriesFromRows(rows: readonly CategoryRow[]): readonly StorefrontCategory[] {
  const byId = new Map<string, CategoryRow>();
  for (const row of rows) {
    if (row.id) byId.set(row.id, row);
  }

  const rootOf = (row: CategoryRow): CategoryRow => {
    let cur = row;
    const seen = new Set<string>();
    while (cur.parent_id && byId.has(cur.parent_id) && !seen.has(cur.id ?? '')) {
      if (cur.id) seen.add(cur.id);
      cur = byId.get(cur.parent_id)!;
    }
    return cur;
  };

  const extraTermsByRootKey = new Map<string, Set<string>>();
  for (const row of rows) {
    if (!row.parent_id) continue;
    const root = rootOf(row);
    if (root === row) continue;
    const key = root.id ?? root.slug;
    const bucket = extraTermsByRootKey.get(key) ?? new Set<string>();
    const childName = row.name.trim().toLowerCase();
    if (childName) bucket.add(childName);
    for (const term of row.match_terms ?? []) {
      const cleaned = term.trim().toLowerCase();
      if (cleaned) bucket.add(cleaned);
    }
    extraTermsByRootKey.set(key, bucket);
  }

  return rows
    .filter((row) => !row.parent_id)
    .map((row) => {
      const terms = (row.match_terms ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean);
      const fallback = row.name.trim().toLowerCase();
      const baseTerms = terms.length > 0 ? terms : [fallback];
      const extras = extraTermsByRootKey.get(row.id ?? row.slug);
      const merged = extras ? [...new Set([...baseTerms, ...extras])] : baseTerms;
      return {
        id: row.slug,
        label: row.name,
        imageUrl: row.image_url || ALL_CATEGORY_IMAGE,
        match: merged,
      };
    });
}
