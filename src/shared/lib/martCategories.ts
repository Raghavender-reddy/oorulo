import type { NearbyListing } from '@/entities/listing';
import type { Shop } from '@/entities/shop';
import type { Town } from '@/entities/town';

export interface MartCategoryItem {
  readonly id: string;
  readonly label: string;
  readonly imageUrl: string;
}

export const MART_CATEGORIES: readonly MartCategoryItem[] = [
  { id: 'rice-atta', label: 'Rice & Atta', imageUrl: '/images/grocery/cat-staples.webp' },
  { id: 'pulses-dals', label: 'Pulses & Dals', imageUrl: '/images/grocery/pulses-dal.webp' },
  { id: 'spices-masalas', label: 'Spices & Masalas', imageUrl: '/images/grocery/spices-masala.webp' },
  { id: 'grocery-essentials', label: 'Grocery Essentials', imageUrl: '/images/grocery/welcome-basket.webp' },
  { id: 'vegetables', label: 'Vegetables', imageUrl: '/images/grocery/cat-fruits-veggies.webp' },
  { id: 'milk-dairy', label: 'Milk & Dairy', imageUrl: '/images/grocery/cat-dairy.webp' },
  { id: 'pickles-chutneys', label: 'Pickles & Chutneys', imageUrl: '/images/grocery/spices-masala.webp' },
  { id: 'tea-coffee', label: 'Tea & Coffee', imageUrl: '/images/grocery/item-milk.webp' },
  { id: 'oils', label: 'Oils', imageUrl: '/images/grocery/cooking-oil.webp' },
  { id: 'beverages', label: 'Beverages', imageUrl: '/images/grocery/pharmacy-ors.webp' },
  { id: 'dry-fruits', label: 'Dry Fruits', imageUrl: '/images/grocery/pulses-dal.webp' },
  { id: 'ice-creams', label: 'Ice Creams', imageUrl: '/images/grocery/dairy-paneer.webp' },
  { id: 'ready-to-cook', label: 'Ready-to-Cook & Instant Food', imageUrl: '/images/grocery/cat-snacks.webp' },
  { id: 'chips-wafers', label: 'Chips & Wafers', imageUrl: '/images/grocery/cat-snacks.webp' },
  { id: 'body-care', label: 'Body Care', imageUrl: '/images/grocery/pharmacy-ors.webp' },
  { id: 'hair-care', label: 'Hair Care', imageUrl: '/images/grocery/pharmacy-ors.webp' },
  { id: 'biscuits-cookies', label: 'Biscuits & Cookies', imageUrl: '/images/grocery/bakery-snacks.webp' },
  { id: 'namkeen-mixtures', label: 'Namkeen & Mixtures', imageUrl: '/images/grocery/cat-snacks.webp' },
  { id: 'chikkis-traditional', label: 'Chikkis & Traditional', imageUrl: '/images/grocery/bakery-snacks.webp' },
  { id: 'chocolates-candies', label: 'Chocolates & Candies', imageUrl: '/images/grocery/promo-bakery.webp' },
  { id: 'papads-fryums', label: 'Papads & Fryums', imageUrl: '/images/grocery/rice-sona.webp' },
  { id: 'breakfast-cereals', label: 'Breakfast & Cereals', imageUrl: '/images/grocery/milk-fresh.webp' },
  { id: 'sauces-spreads', label: 'Sauces & Spreads', imageUrl: '/images/grocery/item-tomato.webp' },
  { id: 'cleaning-essentials', label: 'Cleaning Essentials', imageUrl: '/images/grocery/pharmacy-thermometer.webp' },
  { id: 'household-essentials', label: 'Household Essentials', imageUrl: '/images/grocery/home-electrician.webp' },
  { id: 'health-wellness', label: 'Health & Wellness', imageUrl: '/images/grocery/pharmacy-ors.webp' },
  { id: 'pooja-samagri', label: 'Pooja Samagri', imageUrl: '/images/grocery/item-coriander.webp' },
  { id: 'organics', label: 'Organics', imageUrl: '/images/grocery/fresh-vegetables.webp' },
  { id: 'stationery', label: 'Stationery', imageUrl: '/images/grocery/welcome-basket.webp' },
];

export interface RestaurantShowcase {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly cuisine: string;
  readonly etaMins: number;
  readonly rating: number;
  readonly reviewCount: number;
  readonly pureVeg: boolean;
  readonly offerText: string;
  readonly imageUrl: string;
  readonly addressLine: string;
}

export interface RestaurantMenuItem {
  readonly id: string;
  readonly restaurantSlug: string;
  readonly menuSection: string;
  readonly title: string;
  readonly description: string;
  readonly isVeg: boolean;
  readonly pricePaise: number;
  readonly mrpPaise: number | null;
  readonly bestseller?: boolean;
  readonly imageUrl: string;
}

export const TEMPLATE_RESTAURANTS: readonly RestaurantShowcase[] = [
  {
    id: 'rest-sri-sai-tiffins',
    slug: 'sri-sai-tiffins-meals',
    name: 'Sri Sai Tiffins & Meals',
    cuisine: 'South Indian • Tiffins • Meals',
    etaMins: 20,
    rating: 4.7,
    reviewCount: 640,
    pureVeg: true,
    offerText: '20% OFF up to ₹60',
    imageUrl: '/images/grocery/rice-sona.webp',
    addressLine: 'Temple Street, Main Road',
  },
  {
    id: 'rest-royal-bawarchi',
    slug: 'royal-bawarchi-biryani',
    name: 'Royal Bawarchi Biryani',
    cuisine: 'Hyderabadi Biryani • Kebabs • Curries',
    etaMins: 25,
    rating: 4.6,
    reviewCount: 920,
    pureVeg: false,
    offerText: 'FREE Delivery above ₹199',
    imageUrl: '/images/grocery/spices-masala.webp',
    addressLine: 'Station Road, Town Center',
  },
  {
    id: 'rest-udupi-sagar',
    slug: 'udupi-sagar-veg',
    name: 'Udupi Sagar Family Kitchen',
    cuisine: 'Dosa • Idli • North Indian Veg',
    etaMins: 18,
    rating: 4.8,
    reviewCount: 510,
    pureVeg: true,
    offerText: 'Flat ₹40 OFF',
    imageUrl: '/images/grocery/cat-dairy.webp',
    addressLine: 'Gandhi Chowk, Market Lane',
  },
];

export const TEMPLATE_RESTAURANT_MENU_ITEMS: readonly RestaurantMenuItem[] = [
  {
    id: 'template-food-ghee-masala-dosa',
    restaurantSlug: 'sri-sai-tiffins-meals',
    menuSection: 'Tiffins & Breakfast',
    title: 'Ghee Roast Masala Dosa',
    description: 'Crispy golden dosa roasted in pure cow ghee with spiced potato masala & 2 chutneys.',
    isVeg: true,
    pricePaise: 9500,
    mrpPaise: 11500,
    bestseller: true,
    imageUrl: '/images/grocery/bakery-snacks.webp',
  },
  {
    id: 'template-food-idli-vada',
    restaurantSlug: 'sri-sai-tiffins-meals',
    menuSection: 'Tiffins & Breakfast',
    title: 'Steamed Idli & Medu Vada Combo',
    description: '3 fluffy idlis + 1 crispy medu vada served with hot sambar and coconut chutney.',
    isVeg: true,
    pricePaise: 7000,
    mrpPaise: 8500,
    bestseller: true,
    imageUrl: '/images/grocery/milk-fresh.webp',
  },
  {
    id: 'template-food-andhra-veg-thali',
    restaurantSlug: 'sri-sai-tiffins-meals',
    menuSection: 'Full Meals',
    title: 'Traditional Ooru Veg Thali',
    description: 'Steamed rice, pappu, sambar, rasam, 2 curries, curd, papad, and sweet.',
    isVeg: true,
    pricePaise: 14500,
    mrpPaise: 17000,
    imageUrl: '/images/grocery/rice-sona.webp',
  },
  {
    id: 'template-food-chicken-dum-biryani',
    restaurantSlug: 'royal-bawarchi-biryani',
    menuSection: 'Hyderabadi Biryani',
    title: 'Hyderabadi Chicken Dum Biryani',
    description: 'Long-grain saffron basmati rice slow-cooked on dum with marinated chicken & mirchi ka salan.',
    isVeg: false,
    pricePaise: 22900,
    mrpPaise: 26900,
    bestseller: true,
    imageUrl: '/images/grocery/spices-masala.webp',
  },
  {
    id: 'template-food-paneer-biryani',
    restaurantSlug: 'royal-bawarchi-biryani',
    menuSection: 'Hyderabadi Biryani',
    title: 'Special Kaju Paneer Dum Biryani',
    description: 'Fragrant dum biryani layered with roasted cashews, malai paneer & raita.',
    isVeg: true,
    pricePaise: 19900,
    mrpPaise: 23500,
    bestseller: true,
    imageUrl: '/images/grocery/dairy-paneer.webp',
  },
  {
    id: 'template-food-butter-naan-paneer',
    restaurantSlug: 'udupi-sagar-veg',
    menuSection: 'North Indian Combos',
    title: 'Paneer Butter Masala & 2 Butter Naan',
    description: 'Rich tomato-cashew paneer gravy paired with 2 tandoori butter naans.',
    isVeg: true,
    pricePaise: 18500,
    mrpPaise: 21500,
    bestseller: true,
    imageUrl: '/images/grocery/dairy-paneer.webp',
  },
  {
    id: 'template-food-filter-coffee',
    restaurantSlug: 'udupi-sagar-veg',
    menuSection: 'Beverages',
    title: 'Madras Filter Coffee (Flask 250ml)',
    description: 'Freshly brewed brass-filter decoction coffee with frothy farm milk.',
    isVeg: true,
    pricePaise: 6000,
    mrpPaise: 7000,
    imageUrl: '/images/grocery/item-milk.webp',
  },
];

export function isFoodRestaurantCategory(category: string): boolean {
  const norm = category.trim().toLowerCase();
  return (
    norm.includes('food') ||
    norm.includes('restaurant') ||
    norm.includes('biryani') ||
    norm.includes('tiffin') ||
    norm.includes('cafe')
  );
}

export function restaurantMenuToNearbyListings(
  restaurant: RestaurantShowcase,
  town: Town,
  liveShop?: Shop | null,
): readonly NearbyListing[] {
  const shopId = liveShop?.id ?? `template-rest-${restaurant.slug}`;
  return TEMPLATE_RESTAURANT_MENU_ITEMS.filter(
    (m) => m.restaurantSlug === restaurant.slug,
  ).map((m) => ({
    id: m.id,
    shop_id: shopId,
    town_id: town.id,
    listing_type: 'PRODUCT',
    title: m.title,
    description: m.description,
    category: m.menuSection,
    price_paise: m.pricePaise,
    mrp_paise: m.mrpPaise,
    unit_label: m.isVeg ? 'Pure Veg • 1 Portion' : 'Non-Veg • 1 Portion',
    stock_qty: 30,
    service_duration_mins: null,
    image_url: m.imageUrl,
    is_available: true,
    is_featured: Boolean(m.bestseller),
    shop_name: liveShop?.name ?? restaurant.name,
    shop_slug: liveShop?.slug ?? restaurant.slug,
    shop_kind: 'RETAIL',
    shop_category: 'Food & Restaurants',
    shop_phone_whatsapp: liveShop?.phone_whatsapp ?? '919876543210',
    shop_upi_id: liveShop?.upi_id ?? null,
    shop_address_line: liveShop?.address_line ?? restaurant.addressLine,
    shop_landmark: liveShop?.landmark ?? town.name,
    shop_delivery_radius_meters: liveShop?.delivery_radius_meters ?? 10000,
    shop_min_order_paise: liveShop?.min_order_paise ?? 9900,
    shop_delivery_fee_paise: liveShop?.delivery_fee_paise ?? 2000,
    shop_is_open: liveShop ? liveShop.is_open : true,
    shop_is_verified: true,
    shop_avg_rating: liveShop?.avg_rating ?? restaurant.rating,
    shop_review_count: liveShop?.review_count ?? restaurant.reviewCount,
    shop_lat: liveShop?.lat ?? town.lat,
    shop_lng: liveShop?.lng ?? town.lng,
    distance_km: liveShop?.distance_km ?? 1.2,
  }));
}
