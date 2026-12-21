import { z } from 'zod';

export const ShopKindSchema = z.enum(['RETAIL', 'SERVICE_PROVIDER', 'HYBRID']);
export type ShopKind = z.infer<typeof ShopKindSchema>;

export const ShopSchema = z.object({
  id: z.string().uuid(),
  owner_id: z.string().uuid(),
  town_id: z.string().uuid(),
  name: z.string().min(1),
  slug: z.string().min(1),
  shop_kind: ShopKindSchema.default('RETAIL'),
  category: z.string().min(1),
  description: z.string().nullable(),
  phone_whatsapp: z.string().min(8),
  upi_id: z.string().nullable(),
  address_line: z.string().min(1),
  landmark: z.string().nullable(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  delivery_radius_meters: z.number().int().min(500).max(25000),
  min_order_paise: z.number().int().nonnegative(),
  delivery_fee_paise: z.number().int().nonnegative().nullable(),
  is_open: z.boolean(),
  opens_at: z.string().nullable().optional(),
  closes_at: z.string().nullable().optional(),
  is_verified: z.boolean(),
  is_featured: z.boolean(),
  featured_until: z.string().nullable().optional(),
  cover_image_url: z.string().nullable().optional(),
  avg_rating: z.number().min(0).max(5).default(0),
  review_count: z.number().int().nonnegative().default(0),
  distance_km: z.number().nonnegative().optional(),
});

export type Shop = z.infer<typeof ShopSchema>;

export const CreateShopInputSchema = z.object({
  townId: z.string().uuid(),
  name: z.string().trim().min(2, 'Shop name must be at least 2 characters').max(120),
  shopKind: ShopKindSchema,
  category: z.string().trim().min(2, 'Select a category'),
  description: z.string().trim().max(500).optional(),
  phoneWhatsapp: z
    .string()
    .trim()
    .regex(/^[0-9+]{10,15}$/, 'Enter a valid WhatsApp number with country code (e.g. 9198XXXXXXXX)'),
  upiId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._-]+@[a-zA-Z0-9]+$/, 'Enter a valid UPI ID (e.g. shop@okicici)')
    .or(z.literal(''))
    .optional(),
  addressLine: z.string().trim().min(5, 'Enter street address').max(240),
  landmark: z.string().trim().max(120).optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  deliveryRadiusMeters: z.number().int().min(500).max(25000).default(10000),
  minOrderPaise: z.number().int().nonnegative().default(0),
  deliveryFeePaise: z.number().int().nonnegative().nullable().optional(),
  coverImageUrl: z.string().url().nullable().optional(),
});

export type CreateShopInput = z.infer<typeof CreateShopInputSchema>;

export const UpdateShopDetailsInputSchema = z.object({
  phoneWhatsapp: z
    .string()
    .trim()
    .regex(/^[0-9+]{10,15}$/, 'Enter a valid WhatsApp number with country code')
    .optional(),
  upiId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._-]+@[a-zA-Z0-9]+$/, 'Enter a valid UPI ID (e.g. shop@okicici)')
    .or(z.literal(''))
    .nullable()
    .optional(),
  addressLine: z.string().trim().min(5, 'Enter street address').max(240).optional(),
  landmark: z.string().trim().max(120).nullable().optional(),
  minOrderPaise: z.number().int().nonnegative().optional(),
  deliveryFeePaise: z.number().int().nonnegative().nullable().optional(),
  deliveryRadiusMeters: z.number().int().min(500).max(25000).optional(),
});

export type UpdateShopDetailsInput = z.infer<typeof UpdateShopDetailsInputSchema>;
