import type { z } from 'zod';
import type {
  CreateTownWaitlistInputSchema,
  FeatureFlagSchema,
  ResolveNearestTownResponseSchema,
  TownSchema,
  TownWaitlistEntrySchema,
  WaitlistInterestTypeSchema,
} from './schemas';

export type Town = z.infer<typeof TownSchema>;
export type ResolveNearestTownResult = z.infer<typeof ResolveNearestTownResponseSchema>;
export interface EligibilityResult {
  readonly eligible: boolean;
  readonly reason: string | null;
  readonly distance_m: number | null;
  readonly radius_m: number | null;
}
export type WaitlistInterestType = z.infer<typeof WaitlistInterestTypeSchema>;
export type CreateTownWaitlistInput = z.infer<typeof CreateTownWaitlistInputSchema>;
export type TownWaitlistEntry = z.infer<typeof TownWaitlistEntrySchema>;
export type FeatureFlag = z.infer<typeof FeatureFlagSchema>;
