import type { NearbyListing } from '@/entities/listing';

export interface StorefrontCategory {
  readonly id: string;
  readonly label: string;
  readonly imageUrl: string;
  readonly match: readonly string[];
}

/**
 * Customer-facing storefront categories, matching the Mana Oori screen templates.
 * `match` keeps the category useful against both seeded hub listings and live
 * shop listings, whose categories vary between towns.
 */
export const STOREFRONT_CATEGORIES: readonly StorefrontCategory[] = [
  {
    id: 'veg-fruits',
    label: 'Veg & Fruits',
    imageUrl: '/images/grocery/cat-fruits-veggies.webp',
    match: ['vegetable', 'fruit', 'tomato', 'onion', 'banana', 'palak', 'potato', 'brinjal'],
  },
  {
    id: 'rice-dal',
    label: 'Rice & Dal',
    imageUrl: '/images/grocery/cat-staples.webp',
    match: ['rice', 'dal', 'atta', 'flour', 'pulse', 'toor', 'urad', 'moong', 'chana'],
  },
  {
    id: 'oil-masala',
    label: 'Oil & Masala',
    imageUrl: '/images/grocery/cooking-oil.webp',
    match: ['oil', 'masala', 'spice', 'turmeric', 'chilli', 'powder', 'jeera'],
  },
  {
    id: 'dairy-eggs',
    label: 'Dairy & Eggs',
    imageUrl: '/images/grocery/cat-dairy.webp',
    match: ['milk', 'dairy', 'curd', 'paneer', 'egg', 'butter', 'ghee'],
  },
  {
    id: 'snacks',
    label: 'Snacks',
    imageUrl: '/images/grocery/cat-snacks.webp',
    match: ['snack', 'chips', 'biscuit', 'namkeen', 'cookie', 'wafer'],
  },
  {
    id: 'drinks',
    label: 'Drinks',
    imageUrl: '/images/grocery/pharmacy-ors.webp',
    match: ['drink', 'beverage', 'juice', 'tea', 'coffee', 'water', 'soda'],
  },
  {
    id: 'sweets',
    label: 'Sweets',
    imageUrl: '/images/grocery/bakery-snacks.webp',
    match: ['sweet', 'chikki', 'chocolate', 'candy', 'halwa', 'laddu'],
  },
  {
    id: 'ice-cream',
    label: 'Ice cream',
    imageUrl: '/images/grocery/dairy-paneer.webp',
    match: ['ice cream', 'ice-cream', 'icecream', 'kulfi'],
  },
] as const;

export function matchesStorefrontCategory(
  item: NearbyListing,
  categoryId: string,
  categories: readonly StorefrontCategory[] = STOREFRONT_CATEGORIES,
): boolean {
  if (categoryId === 'all') {
    return true;
  }
  const category = categories.find((row) => row.id === categoryId);
  if (!category) {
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
