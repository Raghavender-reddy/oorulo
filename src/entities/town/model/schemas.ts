import { z } from 'zod';

export const TownSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  slug: z.string().min(1),
  state: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  service_radius_meters: z.number().int().positive(),
  default_search_radius_meters: z.number().int().positive(),
  default_delivery_fee_paise: z.number().int().nonnegative(),
  free_delivery_above_paise: z.number().int().nonnegative(),
  commission_bps: z.number().int().min(0).max(5000),
  enabled_categories: z.array(z.string().min(1)),
  is_launched: z.boolean(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});

export const ResolveNearestTownResponseSchema = z
  .object({
    matched: z.boolean(),
    town: TownSchema.nullable(),
    distance_km: z.number().nonnegative().nullable(),
    all_launched_towns: z.array(TownSchema),
  })
  .superRefine((val, ctx) => {
    if (val.matched && val.town === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['town'],
        message: 'matched is true but town is null',
      });
    }
    if (!val.matched && val.town !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['town'],
        message: 'matched is false but town is non-null',
      });
    }
  });

export const WaitlistInterestTypeSchema = z.enum(['BUYER', 'SHOP_OWNER', 'RIDER']);

export const CreateTownWaitlistInputSchema = z.object({
  requestedTownName: z.string().trim().min(2, 'Please enter your town name').max(120),
  state: z.string().trim().max(80).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  contactHandle: z
    .string()
    .trim()
    .min(5, 'Enter a valid WhatsApp number or email')
    .max(120),
  interestType: WaitlistInterestTypeSchema,
});

export const TownWaitlistEntrySchema = z.object({
  id: z.string().uuid(),
  requested_town_name: z.string(),
  state: z.string().nullable(),
  contact_handle: z.string(),
  interest_type: WaitlistInterestTypeSchema.nullable(),
  created_at: z.string(),
});

export const FeatureFlagSchema = z.object({
  key: z.string().min(1),
  town_id: z.string().uuid().nullable(),
  enabled: z.boolean(),
  payload: z.record(z.unknown()).default({}),
  updated_at: z.string().optional(),
});
