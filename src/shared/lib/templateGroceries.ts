import type { NearbyListing } from '@/entities/listing';
import type { Shop } from '@/entities/shop';
import type { Town } from '@/entities/town';

export interface TemplateListingSpec {
  readonly id: string;
  readonly section: 'flash' | 'bestseller' | 'catalog';
  readonly title: string;
  readonly tagLine: string;
  readonly unitLabel: string;
  readonly category: string;
  readonly pricePaise: number;
  readonly mrpPaise: number | null;
  readonly badgeText?: string;
  readonly badgeTone?: 'green' | 'orange';
  readonly imageUrl: string;
  readonly description: string;
}

export const TEMPLATE_GROCERY_SPECS: readonly TemplateListingSpec[] = [
  {
    id: 'template-tomato-hybrid',
    section: 'flash',
    title: 'Tomato (Hybrid)',
    tagLine: 'Tomato Hybrid • 500g',
    unitLabel: '500 g',
    category: 'Vegetables',
    pricePaise: 1800,
    mrpPaise: 2400,
    badgeText: '15% OFF',
    badgeTone: 'green',
    imageUrl: '/images/grocery/item-tomato.webp',
    description: 'Farm-fresh red hybrid tomatoes picked daily from local growers. Delivered in 15 mins.',
  },
  {
    id: 'template-onion-pyaz',
    section: 'flash',
    title: 'Onion (Pyaz)',
    tagLine: 'Onion (Pyaz) • 1 kg',
    unitLabel: '1 kg',
    category: 'Vegetables',
    pricePaise: 3600,
    mrpPaise: 4500,
    badgeText: '20% OFF',
    badgeTone: 'green',
    imageUrl: '/images/grocery/item-onion.webp',
    description: 'Dry, crisp Nashik-grade red onions sorted for everyday South Indian & Indian cooking.',
  },
  {
    id: 'template-banana-robusta',
    section: 'flash',
    title: 'Banana Robusta',
    tagLine: 'Banana Robusta • 1 Dozen',
    unitLabel: '1 Dozen (approx 1kg)',
    category: 'Fruits',
    pricePaise: 5200,
    mrpPaise: 6500,
    badgeText: '10% OFF',
    badgeTone: 'green',
    imageUrl: '/images/grocery/item-banana.webp',
    description: 'Naturally ripened, sweet Robusta bananas hand-selected at peak freshness.',
  },
  {
    id: 'template-apple-royal-gala',
    section: 'flash',
    title: 'Apple Royal Gala',
    tagLine: 'Apple Royal Gala • 4 units',
    unitLabel: '4 units (approx 600g)',
    category: 'Fruits',
    pricePaise: 12800,
    mrpPaise: 16000,
    badgeText: 'Bestseller',
    badgeTone: 'orange',
    imageUrl: '/images/grocery/item-apple.webp',
    description: 'Crisp, juicy Royal Gala apples with thin skin and rich natural sweetness.',
  },
  {
    id: 'template-fresh-coriander',
    section: 'bestseller',
    title: 'Fresh Coriander',
    tagLine: 'Fresh Coriander • 100g',
    unitLabel: '100g',
    category: 'Vegetables',
    pricePaise: 1200,
    mrpPaise: null,
    imageUrl: '/images/grocery/item-coriander.webp',
    description: 'Aromatic fresh dhania leaves tied in clean kitchen-ready bunches.',
  },
  {
    id: 'template-nandini-milk',
    section: 'bestseller',
    title: 'Nandini GoodLife Milk',
    tagLine: 'Nandini GoodLife Milk • 500ml',
    unitLabel: '500ml',
    category: 'Dairy & Bakery',
    pricePaise: 2700,
    mrpPaise: null,
    imageUrl: '/images/grocery/item-milk.webp',
    description: 'Pasteurized UHT toned milk in a hygienic 500ml stand-up pack.',
  },
  {
    id: 'template-fresh-ginger',
    section: 'bestseller',
    title: 'Fresh Ginger',
    tagLine: 'Fresh Ginger • 100g',
    unitLabel: '100g',
    category: 'Vegetables',
    pricePaise: 1800,
    mrpPaise: null,
    imageUrl: '/images/grocery/item-ginger.webp',
    description: 'Clean, aromatic mature ginger roots washed and ready for chai and curries.',
  },
  {
    id: 'template-crunchy-snacks',
    section: 'catalog',
    title: 'Crunchy Potato Chips & Cookies Combo',
    tagLine: 'Snacks & Munchies • 250g',
    unitLabel: '250g pack',
    category: 'Dairy & Bakery',
    pricePaise: 6000,
    mrpPaise: 7500,
    badgeText: '20% OFF',
    badgeTone: 'green',
    imageUrl: '/images/grocery/cat-snacks.webp',
    description: 'Crispy salted potato chips and chocolate chip cookies for tea-time snacking.',
  },
  {
    id: 'template-staples-atta-rice',
    section: 'catalog',
    title: 'Sona Masoori Rice & Toor Dal Pack',
    tagLine: 'Atta, Rice & Dal • 5 kg',
    unitLabel: '5 kg combo',
    category: 'Groceries',
    pricePaise: 32500,
    mrpPaise: 38000,
    badgeText: '15% OFF',
    badgeTone: 'green',
    imageUrl: '/images/grocery/cat-staples.webp',
    description: 'Daily staples combo featuring aged Sona Masoori rice and unpolished yellow toor dal.',
  },
];

export function buildTemplateListings(
  town: Town,
  anchorShop?: Shop | null,
): readonly NearbyListing[] {
  const shopId = anchorShop?.id ?? `template-shop-${town.id}`;
  const shopName = anchorShop?.name ?? `OoruLo Express Kirana`;
  const shopSlug = anchorShop?.slug ?? 'oorulo-express';

  return TEMPLATE_GROCERY_SPECS.map((spec) => ({
    id: spec.id,
    shop_id: shopId,
    town_id: town.id,
    listing_type: 'PRODUCT',
    title: spec.title,
    description: spec.description,
    category: spec.category,
    price_paise: spec.pricePaise,
    mrp_paise: spec.mrpPaise,
    unit_label: spec.unitLabel,
    stock_qty: 40,
    service_duration_mins: null,
    image_url: spec.imageUrl,
    is_available: true,
    is_featured: true,
    shop_name: shopName,
    shop_slug: shopSlug,
    shop_kind: 'RETAIL',
    shop_category: spec.category,
    shop_phone_whatsapp: anchorShop?.phone_whatsapp ?? '919876543210',
    shop_upi_id: anchorShop?.upi_id ?? null,
    shop_address_line: anchorShop?.address_line ?? `Main Bazaar Road, ${town.name}`,
    shop_landmark: anchorShop?.landmark ?? `${town.name} Center`,
    shop_delivery_radius_meters: anchorShop?.delivery_radius_meters ?? 10000,
    shop_min_order_paise: anchorShop?.min_order_paise ?? 0,
    shop_delivery_fee_paise: anchorShop?.delivery_fee_paise ?? town.default_delivery_fee_paise,
    shop_is_open: anchorShop ? anchorShop.is_open : true,
    shop_is_verified: true,
    shop_avg_rating: anchorShop?.avg_rating ?? 4.8,
    shop_review_count: anchorShop?.review_count ?? 42,
    shop_lat: anchorShop?.lat ?? town.lat,
    shop_lng: anchorShop?.lng ?? town.lng,
    distance_km: anchorShop?.distance_km ?? 0.8,
  }));
}
