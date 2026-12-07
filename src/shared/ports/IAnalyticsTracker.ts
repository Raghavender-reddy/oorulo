import type { DomainError, Result } from '@/shared/lib/result';

export interface TownAnalyticsSummary {
  readonly total_shops: number;
  readonly verified_shops: number;
  readonly total_listings: number;
  readonly total_orders: number;
  readonly delivered_orders: number;
  readonly gmv_paise: number;
  readonly events_7d: number;
  readonly waitlist_count: number;
}

export interface IAnalyticsTracker {
  track(
    eventName: string,
    options?: {
      readonly userId?: string;
      readonly townId?: string;
      readonly entityId?: string;
      readonly metadata?: Record<string, unknown>;
    },
  ): Promise<void>;
  getTownSummary(townId: string): Promise<Result<TownAnalyticsSummary, DomainError>>;
}
