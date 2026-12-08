export const GROCERY_HERO_IMAGES = {
  heroVeggies: '/images/grocery/hero-veggies.webp',
  promoVeg: '/images/grocery/promo-veg-basket.webp',
  promoBakery: '/images/grocery/promo-bakery.webp',
} as const;

export interface QuickCategoryTile {
  readonly id: string;
  readonly label: string;
  readonly categoryFilter: string;
  readonly searchHint?: string;
  readonly imageUrl: string;
  readonly bgClass: string;
  readonly badge?: string;
}

export const QUICK_CATEGORY_TILES: readonly QuickCategoryTile[] = [
  {
    id: 'rice',
    label: 'Rice',
    categoryFilter: 'Groceries',
    searchHint: 'rice',
    imageUrl: '/images/grocery/rice-sona.webp',
    bgClass: 'bg-emerald-50',
  },
  {
    id: 'pulses',
    label: 'Pulses',
    categoryFilter: 'Groceries',
    searchHint: 'dal',
    imageUrl: '/images/grocery/pulses-dal.webp',
    bgClass: 'bg-amber-50',
    badge: 'New',
  },
  {
    id: 'vegetables',
    label: 'Veggies',
    categoryFilter: 'Vegetables',
    imageUrl: '/images/grocery/fresh-vegetables.webp',
    bgClass: 'bg-rose-50',
  },
  {
    id: 'fruits',
    label: 'Fruits',
    categoryFilter: 'Fruits',
    imageUrl: '/images/grocery/fresh-fruits.webp',
    bgClass: 'bg-sky-50',
  },
  {
    id: 'dairy',
    label: 'Milk',
    categoryFilter: 'Dairy & Bakery',
    imageUrl: '/images/grocery/milk-fresh.webp',
    bgClass: 'bg-amber-50',
  },
  {
    id: 'bakery',
    label: 'Bread',
    categoryFilter: 'Dairy & Bakery',
    searchHint: 'bread',
    imageUrl: '/images/grocery/bakery-snacks.webp',
    bgClass: 'bg-emerald-50',
  },
  {
    id: 'oils',
    label: 'Oils',
    categoryFilter: 'Groceries',
    searchHint: 'oil',
    imageUrl: '/images/grocery/cooking-oil.webp',
    bgClass: 'bg-orange-50',
  },
  {
    id: 'pharmacy',
    label: 'Spices',
    categoryFilter: 'Groceries',
    searchHint: 'spice',
    imageUrl: '/images/grocery/spices-masala.webp',
    bgClass: 'bg-rose-50',
  },
];

const KEYWORD_IMAGE_RULES: ReadonlyArray<{
  readonly keywords: readonly string[];
  readonly url: string;
}> = [
  { keywords: ['rice', 'sona', 'basmati', 'poha', 'atta', 'flour'], url: '/images/grocery/rice-sona.webp' },
  { keywords: ['oil', 'ghee', 'groundnut', 'sunflower', 'mustard'], url: '/images/grocery/cooking-oil.webp' },
  { keywords: ['dal', 'lentil', 'pulse', 'toor', 'moong', 'chana'], url: '/images/grocery/pulses-dal.webp' },
  { keywords: ['paneer', 'cheese', 'butter', 'curd', 'dahi', 'ghee'], url: '/images/grocery/dairy-paneer.webp' },
  { keywords: ['milk', 'a2', 'dairy', 'lassi'], url: '/images/grocery/milk-fresh.webp' },
  { keywords: ['bread', 'bakery', 'croissant', 'khakhra', 'loaf', 'biscuit', 'snack'], url: '/images/grocery/bakery-snacks.webp' },
  { keywords: ['apple', 'banana', 'mango', 'grape', 'fruit'], url: '/images/grocery/fresh-fruits.webp' },
  { keywords: ['vegetable', 'tomato', 'onion', 'potato', 'pepper', 'broccoli', 'spinach'], url: '/images/grocery/fresh-vegetables.webp' },
  { keywords: ['spice', 'turmeric', 'masala', 'chili', 'coriander', 'jeera'], url: '/images/grocery/spices-masala.webp' },
  { keywords: ['thermometer', 'bp', 'monitor', 'oximeter'], url: '/images/grocery/pharmacy-thermometer.webp' },
  { keywords: ['ors', 'hydration', 'pharmacy', 'medicine', 'tablet', 'syrup'], url: '/images/grocery/pharmacy-ors.webp' },
  { keywords: ['ac ', 'split ac', 'air conditioner', 'fridge', 'cooling'], url: '/images/grocery/home-ac.webp' },
  { keywords: ['electrician', 'wiring', 'plumb', 'repair', 'service', 'fan', 'inverter'], url: '/images/grocery/home-electrician.webp' },
];

/**
 * Resolves a product or service photo URL. Uses explicit DB URL if set,
 * otherwise matches free curated assets in /images/grocery/ by title & category.
 */
export function resolveProductImageUrl(
  title: string,
  category: string,
  explicitUrl?: string | null,
): string {
  if (explicitUrl && explicitUrl.trim().length > 0) {
    return explicitUrl;
  }

  const haystack = `${title} ${category}`.toLowerCase();
  for (const rule of KEYWORD_IMAGE_RULES) {
    if (rule.keywords.some((kw) => haystack.includes(kw))) {
      return rule.url;
    }
  }

  return '/images/grocery/promo-veg-basket.webp';
}

export const CARD_PASTEL_TINTS = [
  'bg-emerald-50/90',
  'bg-amber-50/90',
  'bg-rose-50/85',
  'bg-lime-50/90',
  'bg-sky-50/85',
  'bg-orange-50/85',
] as const;
