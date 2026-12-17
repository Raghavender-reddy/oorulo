import type {
  EligibilityResult,
  CreateTownWaitlistInput,
  FeatureFlag,
  ResolveNearestTownResult,
  Town,
  TownWaitlistEntry,
} from '@/entities/town';
import type { DomainError, Result } from '@/shared/lib/result';

export interface ITownRepository {
  resolveNearestTown(
    lat: number,
    lng: number,
  ): Promise<Result<ResolveNearestTownResult, DomainError>>;
  /** Hub-based delivery eligibility (radius comes from the hub shop / platform settings). */
  checkEligibility(
    lat: number,
    lng: number,
    accuracyM: number | null,
  ): Promise<Result<EligibilityResult, DomainError>>;
  listLaunchedTowns(): Promise<Result<Town[], DomainError>>;
  getTownBySlug(slug: string): Promise<Result<Town, DomainError>>;
  submitWaitlist(
    input: CreateTownWaitlistInput,
  ): Promise<Result<TownWaitlistEntry, DomainError>>;
  getTownFeatureFlags(townId: string): Promise<Result<FeatureFlag[], DomainError>>;
}
