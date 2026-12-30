import { describe, expect, it } from 'vitest';
import { dishDietaryType, isNonVegDish } from '@/features/customer-flow/model/useFoodCatalog';

describe('dishDietaryType (food safety compliance)', () => {
  it('returns null for untagged dishes so Telugu non-veg items are never falsely badged VEG', () => {
    expect(
      dishDietaryType({ title: 'Natukodi Pulusu', category: 'Curry', description: 'Spicy country style' }),
    ).toBeNull();
    expect(
      dishDietaryType({ title: 'Royyala Vepudu', category: 'Starters', description: null }),
    ).toBeNull();
    expect(
      dishDietaryType({ title: 'Chapala Pulusu', category: 'Mains', description: null }),
    ).toBeNull();
  });

  it('honors explicit server dietary_type values', () => {
    expect(
      dishDietaryType({ title: 'Paneer Curry', category: 'Curry', description: null, dietary_type: 'VEG' }),
    ).toBe('VEG');
    expect(
      dishDietaryType({ title: 'Natukodi Pulusu', category: 'Curry', description: null, dietary_type: 'NON_VEG' }),
    ).toBe('NON_VEG');
    expect(
      dishDietaryType({ title: 'Omelette', category: 'Breakfast', description: null, dietary_type: 'EGG' }),
    ).toBe('EGG');
  });

  it('detects Telugu transliterated non-veg terms in legacy isNonVegDish helper', () => {
    expect(isNonVegDish({ title: 'Natukodi Fry', category: 'Food', description: null })).toBe(true);
    expect(isNonVegDish({ title: 'Royyalu Biryani', category: 'Food', description: null })).toBe(true);
    expect(isNonVegDish({ title: 'Chapala Pulusu', category: 'Food', description: null })).toBe(true);
  });
});
