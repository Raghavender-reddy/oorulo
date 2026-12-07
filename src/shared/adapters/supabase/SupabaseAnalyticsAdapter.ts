import type { SupabaseClient } from '@supabase/supabase-js';
import {
  NetworkError,
  ValidationError,
  err,
  mapPostgrestError,
  ok,
  type DomainError,
  type Result,
} from '@/shared/lib/result';
import type { IAnalyticsTracker, TownAnalyticsSummary } from '@/shared/ports/IAnalyticsTracker';
import { z } from 'zod';

const TownAnalyticsSummarySchema = z.object({
  total_shops: z.number().int().nonnegative(),
  verified_shops: z.number().int().nonnegative(),
  total_listings: z.number().int().nonnegative(),
  total_orders: z.number().int().nonnegative(),
  delivered_orders: z.number().int().nonnegative(),
  gmv_paise: z.number().int().nonnegative(),
  events_7d: z.number().int().nonnegative(),
  waitlist_count: z.number().int().nonnegative(),
});

export class SupabaseAnalyticsAdapter implements IAnalyticsTracker {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  public async track(
    eventName: string,
    options?: {
      readonly userId?: string;
      readonly townId?: string;
      readonly entityId?: string;
      readonly metadata?: Record<string, unknown>;
    },
  ): Promise<void> {
    try {
      await this.client.from('analytics_events').insert({
        event_name: eventName,
        user_id: options?.userId ?? null,
        town_id: options?.townId ?? null,
        entity_id: options?.entityId ?? null,
        metadata: options?.metadata ?? {},
      });
    } catch {
      // Analytics tracking must never disrupt user interactions
    }
  }

  public async getTownSummary(townId: string): Promise<Result<TownAnalyticsSummary, DomainError>> {
    try {
      const { data, error } = await this.client.rpc('get_town_analytics_summary', {
        p_town_id: townId,
      });

      if (error) {
        return err(mapPostgrestError(error, 'getTownSummary'));
      }

      const parsed = TownAnalyticsSummarySchema.safeParse(data);
      if (!parsed.success) {
        return err(new ValidationError('Malformed analytics summary', parsed.error.message));
      }

      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to fetch town analytics', caught));
    }
  }
}
