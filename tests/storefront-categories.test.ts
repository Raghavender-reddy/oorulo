import { describe, expect, it } from 'vitest';
import type { NearbyListing } from '@/entities/listing';
import { categoriesFromRows, matchesStorefrontCategory } from '@/features/customer-flow/model/storefrontCategories';

const item = (title: string, category = 'Grocery'): NearbyListing =>
  ({ title, category, description: null }) as unknown as NearbyListing;

describe('storefront categories from the database', () => {
  it('uses admin match words, falls back to the name, and uses the slug as id', () => {
    const cats = categoriesFromRows([
      { name: 'Bakery', slug: 'bakery', image_url: null, match_terms: ['bread', 'bun'] },
      { name: 'Pickles', slug: 'pickles', image_url: '/x.webp', match_terms: [] },
    ]);
    expect(cats.map((c) => c.id)).toEqual(['bakery', 'pickles']);
    expect(cats[1]?.imageUrl).toBe('/x.webp');
    expect(matchesStorefrontCategory(item('Milk Bread'), 'bakery', cats)).toBe(true);
    expect(matchesStorefrontCategory(item('Mango Pickles 250 g'), 'pickles', cats)).toBe(true);
    expect(matchesStorefrontCategory(item('Basmati Rice'), 'bakery', cats)).toBe(false);
  });
});
