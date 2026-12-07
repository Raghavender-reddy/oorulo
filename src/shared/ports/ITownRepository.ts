import type {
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
  listLaunchedTowns(): Promise<Result<Town[], DomainError>>;
  getTownBySlug(slug: string): Promise<Result<Town, DomainError>>;
  submitWaitlist(
    input: CreateTownWaitlistInput,
  ): Promise<Result<TownWaitlistEntry, DomainError>>;
  getTownFeatureFlags(townId: string): Promise<Result<FeatureFlag[], DomainError>>;
}
