import { z } from 'zod';

export const UserRoleSchema = z.enum(['BUYER', 'SELLER', 'SUPER_ADMIN']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const UserProfileSchema = z.object({
  id: z.string().uuid(),
  full_name: z.string().min(1),
  phone: z.string().nullable(),
  role: UserRoleSchema,
  preferred_town_id: z.string().uuid().nullable(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});

export type UserProfile = z.infer<typeof UserProfileSchema>;
