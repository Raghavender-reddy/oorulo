export const FALLBACK_PRODUCT_IMAGE = '/images/grocery/welcome-basket.webp';

export const GROCERY_HERO_IMAGES = {
  welcomeBasket: '/images/grocery/welcome-basket.webp',
  heroVeggies: '/images/grocery/hero-veggies.webp',
  promoVeg: '/images/grocery/hero-bowl.webp',
  promoBakery: '/images/grocery/promo-bakery.webp',
  catFruitsVeggies: '/images/grocery/cat-fruits-veggies.webp',
  catDairyBreakfast: '/images/grocery/cat-dairy.webp',
  catSnacksMunchies: '/images/grocery/cat-snacks.webp',
  catAttaRiceDal: '/images/grocery/cat-staples.webp',
} as const;

export interface QuickCategoryTile {
  readonly id: string;
  readonly label: string;
  readonly subtitle: string;
  readonly categoryFilter: string;
  readonly searchHint?: string;
  readonly imageUrl: string;
  readonly bgClass: string;
  readonly badge?: string;
}

export const TOP_CATEGORY_CARDS: readonly QuickCategoryTile[] = [
  {
    id: 'fruits-veggies',
    label: 'Fruits & Veggies',
    subtitle: '15 MINS',
    categoryFilter: 'Vegetables',
    imageUrl: '/images/grocery/cat-fruits-veggies.webp',
    bgClass: 'bg-white',
  },
  {
    id: 'dairy-breakfast',
    label: 'Dairy & Breakfast',
    subtitle: '15 MINS',
    categoryFilter: 'Dairy & Bakery',
    imageUrl: '/images/grocery/cat-dairy.webp',
    bgClass: 'bg-white',
  },
  {
    id: 'snacks-munchies',
    label: 'Snacks & Munchies',
    subtitle: '15 MINS',
    categoryFilter: 'Dairy & Bakery',
    searchHint: 'snack',
    imageUrl: '/images/grocery/cat-snacks.webp',
    bgClass: 'bg-white',
  },
  {
    id: 'atta-rice-dal',
    label: 'Atta, Rice & Dal',
    subtitle: '15 MINS',
    categoryFilter: 'Groceries',
    searchHint: 'rice',
    imageUrl: '/images/grocery/cat-staples.webp',
    bgClass: 'bg-white',
  },
];

export const QUICK_CATEGORY_TILES: readonly QuickCategoryTile[] = [
  {
    id: 'tomatoes',
    label: 'Tomatoes',
    subtitle: '15 MINS',
    categoryFilter: 'Vegetables',
    imageUrl: '/images/grocery/item-tomato.webp',
    bgClass: 'bg-error-bg',
    badge: 'New',
  },
  {
    id: 'milk',
    label: 'Milk & Curd',
    subtitle: '15 MINS',
    categoryFilter: 'Dairy & Bakery',
    imageUrl: '/images/grocery/milk-fresh.webp',
    bgClass: 'bg-warn-bg',
  },
  {
    id: 'rice',
    label: 'Atta & Rice',
    subtitle: '15 MINS',
    categoryFilter: 'Groceries',
    searchHint: 'rice',
    imageUrl: '/images/grocery/cat-staples.webp',
    bgClass: 'bg-tint',
  },
  {
    id: 'fruits',
    label: 'Apples & Fruit',
    subtitle: '15 MINS',
    categoryFilter: 'Fruits',
    imageUrl: '/images/grocery/item-apple.webp',
    bgClass: 'bg-tint',
  },
  {
    id: 'onions',
    label: 'Onions',
    subtitle: '15 MINS',
    categoryFilter: 'Vegetables',
    imageUrl: '/images/grocery/item-onion.webp',
    bgClass: 'bg-error-bg',
  },
  {
    id: 'snacks',
    label: 'Snacks',
    subtitle: '15 MINS',
    categoryFilter: 'Dairy & Bakery',
    imageUrl: '/images/grocery/cat-snacks.webp',
    bgClass: 'bg-warn-bg',
  },
  {
    id: 'oils',
    label: 'Oils & Dal',
    subtitle: '15 MINS',
    categoryFilter: 'Groceries',
    searchHint: 'oil',
    imageUrl: '/images/grocery/cooking-oil.webp',
    bgClass: 'bg-warn-bg',
  },
  {
    id: 'spices',
    label: 'Spices & Herbs',
    subtitle: '15 MINS',
    categoryFilter: 'Groceries',
    searchHint: 'spice',
    imageUrl: '/images/grocery/item-ginger.webp',
    bgClass: 'bg-tint',
  },
];

const KEYWORD_IMAGE_RULES: ReadonlyArray<{
  readonly keywords: readonly string[];
  readonly url: string;
}> = [
  { keywords: ['tomato'], url: '/images/grocery/item-tomato.webp' },
  { keywords: ['onion', 'pyaz'], url: '/images/grocery/item-onion.webp' },
  { keywords: ['banana', 'robusta'], url: '/images/grocery/item-banana.webp' },
  { keywords: ['apple', 'gala', 'fruit'], url: '/images/grocery/item-apple.webp' },
  { keywords: ['coriander', 'dhania', 'leaf'], url: '/images/grocery/item-coriander.webp' },
  { keywords: ['ginger', 'adrak'], url: '/images/grocery/item-ginger.webp' },
  { keywords: ['rice', 'sona', 'basmati', 'poha', 'atta', 'flour'], url: '/images/grocery/cat-staples.webp' },
  { keywords: ['oil', 'ghee', 'groundnut', 'sunflower', 'mustard'], url: '/images/grocery/cooking-oil.webp' },
  { keywords: ['dal', 'lentil', 'pulse', 'toor', 'moong', 'chana'], url: '/images/grocery/pulses-dal.webp' },
  { keywords: ['paneer', 'cheese'], url: '/images/grocery/dairy-paneer.webp' },
  { keywords: ['milk', 'nandini', 'goodlife', 'a2', 'lassi'], url: '/images/grocery/item-milk.webp' },
  { keywords: ['butter', 'curd', 'dahi', 'dairy'], url: '/images/grocery/cat-dairy.webp' },
  { keywords: ['bread', 'bakery', 'croissant', 'khakhra', 'loaf', 'biscuit', 'snack'], url: '/images/grocery/cat-snacks.webp' },
  { keywords: ['vegetable', 'potato', 'pepper', 'broccoli', 'spinach', 'basket'], url: '/images/grocery/fresh-vegetables.webp' },
  { keywords: ['spice', 'turmeric', 'masala', 'chili', 'jeera'], url: '/images/grocery/spices-masala.webp' },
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

  return FALLBACK_PRODUCT_IMAGE;
}

export const CARD_PASTEL_TINTS = [
  'bg-tint/90',
  'bg-warn-bg/90',
  'bg-error-bg/85',
  'bg-tint',
  'bg-tint/85',
  'bg-warn-bg/85',
] as const;
