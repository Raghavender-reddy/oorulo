import { z } from 'zod';
import { ShopKindSchema } from '@/entities/shop';

export const ListingTypeSchema = z.enum(['PRODUCT', 'SERVICE']);
export type ListingType = z.infer<typeof ListingTypeSchema>;

export const ListingSchema = z.object({
  id: z.string().uuid(),
  shop_id: z.string().uuid(),
  town_id: z.string().uuid(),
  listing_type: ListingTypeSchema,
  title: z.string().min(1),
  description: z.string().nullable(),
  category: z.string().min(1),
  price_paise: z.number().int().nonnegative(),
  mrp_paise: z.number().int().nonnegative().nullable(),
  unit_label: z.string().min(1),
  stock_qty: z.number().int().nonnegative(),
  service_duration_mins: z.number().int().positive().nullable().optional(),
  image_url: z.string().nullable().optional(),
  is_available: z.boolean(),
  is_featured: z.boolean(),
  created_at: z.string().optional(),
});

export type Listing = z.infer<typeof ListingSchema>;

export const NearbyListingSchema = ListingSchema.extend({
  shop_name: z.string().min(1),
  shop_slug: z.string().min(1),
  shop_kind: ShopKindSchema.default('RETAIL'),
  shop_category: z.string().min(1),
  shop_phone_whatsapp: z.string().min(8),
  shop_upi_id: z.string().nullable(),
  shop_address_line: z.string().min(1),
  shop_landmark: z.string().nullable(),
  shop_delivery_radius_meters: z.number().int().positive(),
  shop_min_order_paise: z.number().int().nonnegative(),
  shop_delivery_fee_paise: z.number().int().nonnegative(),
  shop_is_open: z.boolean(),
  shop_is_verified: z.boolean(),
  shop_avg_rating: z.number().min(0).max(5).default(0),
  shop_review_count: z.number().int().nonnegative().default(0),
  shop_lat: z.number(),
  shop_lng: z.number(),
  distance_km: z.number().nonnegative(),
  /** False for a partner shop (restaurant); undefined when the source does not say. */
  shop_is_hub: z.boolean().optional(),
});

export type NearbyListing = z.infer<typeof NearbyListingSchema>;

export const NearbyListingsResponseSchema = z.object({
  items: z.array(NearbyListingSchema),
  total_count: z.number().int().nonnegative(),
});

export type NearbyListingsResponse = z.infer<typeof NearbyListingsResponseSchema>;

export const CreateListingInputSchema = z.object({
  shopId: z.string().uuid(),
  townId: z.string().uuid(),
  listingType: ListingTypeSchema,
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(140),
  description: z.string().trim().max(600).optional(),
  category: z.string().trim().min(2, 'Category is required'),
  pricePaise: z.number().int().positive('Price must be greater than zero'),
  mrpPaise: z.number().int().positive().nullable().optional(),
  unitLabel: z.string().trim().min(1, 'Unit label is required').max(40),
  stockQty: z.number().int().nonnegative().default(0),
  serviceDurationMins: z.number().int().positive().nullable().optional(),
  imageUrl: z.string().url().nullable().optional(),
});

export type CreateListingInput = z.infer<typeof CreateListingInputSchema>;

export const UpdateListingInputSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(140).optional(),
  description: z.string().trim().max(600).nullable().optional(),
  category: z.string().trim().min(2, 'Category is required').optional(),
  pricePaise: z.number().int().positive('Price must be greater than zero').optional(),
  mrpPaise: z.number().int().positive().nullable().optional(),
  unitLabel: z.string().trim().min(1, 'Unit label is required').max(40).optional(),
  stockQty: z.number().int().nonnegative().optional(),
  serviceDurationMins: z.number().int().positive().nullable().optional(),
  isAvailable: z.boolean().optional(),
});

export type UpdateListingInput = z.infer<typeof UpdateListingInputSchema>;
