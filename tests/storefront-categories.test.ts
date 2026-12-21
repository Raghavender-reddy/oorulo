import { describe, expect, it } from 'vitest';
import type { NearbyListing } from '@/entities/listing';
import { categoriesFromRows, matchesStorefrontCategory } from '@/features/customer-flow/model/storefrontCategories';
import { isFoodListing } from '@/features/customer-flow/model/useStorefront';

const item = (title: string, category = 'Grocery'): NearbyListing =>
  ({ title, category, description: null }) as unknown as NearbyListing;

describe('storefront categories from the database', () => {
  it('uses admin match words, falls back to the name, and uses the slug as id', () => {
    const cats = categoriesFromRows([
      { name: 'Bakery', slug: 'bakery', image_url: null, match_terms: ['bread', 'bun'] },
      { name: 'Pickles', slug: 'pickles', image_url: '/x.webp', match_terms: [] },
      { name: 'Snacks', slug: 'snacks', image_url: null, match_terms: ['chips', 'biscuit'] },
    ]);
    expect(cats.map((c) => c.id)).toEqual(['bakery', 'pickles', 'snacks']);
    expect(cats[1]?.imageUrl).toBe('/x.webp');
    expect(matchesStorefrontCategory(item('Milk Bread'), 'bakery', cats)).toBe(true);
    expect(matchesStorefrontCategory(item('Mango Pickles 250 g'), 'pickles', cats)).toBe(true);
    expect(matchesStorefrontCategory(item('Basmati Rice'), 'bakery', cats)).toBe(false);
    // Exact listing.category match still works even when title isn't in match_terms
    expect(matchesStorefrontCategory(item('Croissant', 'Bakery'), 'bakery', cats)).toBe(true);
    expect(matchesStorefrontCategory(item('Kurkure Masala', 'Snacks'), 'snacks', cats)).toBe(true);
  });

  it('folds active child subcategories into parent storefront category matching', () => {
    const cats = categoriesFromRows([
      {
        id: 'cat-snacks',
        parent_id: null,
        name: 'Snacks',
        slug: 'snacks',
        image_url: null,
        match_terms: ['chips'],
      },
      {
        id: 'cat-biscuits',
        parent_id: 'cat-snacks',
        name: 'Glucose Biscuits',
        slug: 'glucose-biscuits',
        image_url: null,
        match_terms: ['parle'],
      },
    ]);
    expect(cats.map((c) => c.id)).toEqual(['snacks']);
    expect(matchesStorefrontCategory(item('Parle - G', 'Glucose Biscuits'), 'snacks', cats)).toBe(true);
  });

  it('keeps grocery Snacks out of Food while classifying restaurant dishes as food', () => {
    expect(isFoodListing(item('Kurkure Masala', 'Snacks'))).toBe(false);
    expect(isFoodListing(item('Evening Snack Mix', 'Snacks'))).toBe(false);
    expect(isFoodListing(item('Ghee Roast Masala Dosa', 'South Indian Food'))).toBe(true);
    expect(isFoodListing(item('Hyderabadi Chicken Dum Biryani', 'South Indian Food'))).toBe(true);
  });
});
