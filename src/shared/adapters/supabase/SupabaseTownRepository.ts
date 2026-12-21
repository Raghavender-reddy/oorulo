import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CreateTownWaitlistInputSchema,
  FeatureFlagSchema,
  ResolveNearestTownResponseSchema,
  TownSchema,
  TownWaitlistEntrySchema,
  type CreateTownWaitlistInput,
  type EligibilityResult,
  type FeatureFlag,
  type ResolveNearestTownResult,
  type Town,
  type TownWaitlistEntry,
} from '@/entities/town';
import {
  DomainError,
  NetworkError,
  NotFoundError,
  ValidationError,
  err,
  mapPostgrestError,
  ok,
  type Result,
} from '@/shared/lib/result';
import type { ITownRepository } from '@/shared/ports/ITownRepository';

interface RawTownRow {
  id: unknown;
  name: unknown;
  slug: unknown;
  state: unknown;
  center?: unknown;
  lat?: unknown;
  lng?: unknown;
  service_radius_meters: unknown;
  default_search_radius_meters: unknown;
  default_delivery_fee_paise: unknown;
  free_delivery_above_paise: unknown;
  commission_bps: unknown;
  enabled_categories: unknown;
  is_launched: unknown;
  created_at?: unknown;
  updated_at?: unknown;
}

function parseEwkbHexPoint(hex: string): { lat: number; lng: number } | null {
  const clean = hex.trim();
  if (!/^[0-9a-fA-F]+$/.test(clean) || clean.length < 42) {
    return null;
  }

  const byteLength = clean.length / 2;
  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < byteLength; i += 1) {
    const byteHex = clean.slice(i * 2, i * 2 + 2);
    bytes[i] = Number.parseInt(byteHex, 16);
  }

  const view = new DataView(bytes.buffer);
  const littleEndian = view.getUint8(0) === 1;
  const typeWithFlags = view.getUint32(1, littleEndian);
  const hasSrid = (typeWithFlags & 0x20000000) !== 0;
  const coordOffset = hasSrid ? 9 : 5;

  if (bytes.byteLength < coordOffset + 16) {
    return null;
  }

  const lng = view.getFloat64(coordOffset, littleEndian);
  const lat = view.getFloat64(coordOffset + 8, littleEndian);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  return { lat, lng };
}

function extractCoordinates(row: RawTownRow): { lat: number; lng: number } | null {
  if (typeof row.lat === 'number' && typeof row.lng === 'number') {
    return { lat: row.lat, lng: row.lng };
  }

  const center = row.center;
  if (center !== null && typeof center === 'object') {
    const geo = center as { type?: unknown; coordinates?: unknown };
    if (geo.type === 'Point' && Array.isArray(geo.coordinates) && geo.coordinates.length >= 2) {
      const lngVal = geo.coordinates[0];
      const latVal = geo.coordinates[1];
      if (typeof lngVal === 'number' && typeof latVal === 'number') {
        return { lat: latVal, lng: lngVal };
      }
    }
  }

  if (typeof center === 'string') {
    const wktMatch = /^POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)$/i.exec(
      center.trim(),
    );
    if (wktMatch !== null) {
      const lngStr = wktMatch[1];
      const latStr = wktMatch[2];
      if (lngStr !== undefined && latStr !== undefined) {
        return { lat: Number(latStr), lng: Number(lngStr) };
      }
    }

    const ewkbCoords = parseEwkbHexPoint(center);
    if (ewkbCoords !== null) {
      return ewkbCoords;
    }
  }

  return null;
}

function normalizeTownRow(row: RawTownRow): Result<Town, DomainError> {
  const coords = extractCoordinates(row);
  if (coords === null) {
    return err(new ValidationError('Town location coordinates could not be parsed'));
  }

  const parsed = TownSchema.safeParse({
    id: row.id,
    name: row.name,
    slug: row.slug,
    state: row.state,
    lat: coords.lat,
    lng: coords.lng,
    service_radius_meters: Number(row.service_radius_meters),
    default_search_radius_meters: Number(row.default_search_radius_meters),
    default_delivery_fee_paise: Number(row.default_delivery_fee_paise),
    free_delivery_above_paise: Number(row.free_delivery_above_paise),
    commission_bps: Number(row.commission_bps),
    enabled_categories: row.enabled_categories,
    is_launched: row.is_launched,
    created_at: typeof row.created_at === 'string' ? row.created_at : undefined,
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : undefined,
  });

  if (!parsed.success) {
    return err(new ValidationError('Invalid town record from database', parsed.error.message));
  }

  return ok(parsed.data);
}

export class SupabaseTownRepository implements ITownRepository {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  public async resolveNearestTown(
    lat: number,
    lng: number,
  ): Promise<Result<ResolveNearestTownResult, DomainError>> {
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return err(new ValidationError('Invalid GPS coordinates provided'));
    }

    try {
      const { data, error } = await this.client.rpc('resolve_nearest_town', {
        p_lat: lat,
        p_lng: lng,
      });

      if (error) {
        return err(mapPostgrestError(error, 'resolve_nearest_town'));
      }

      const parsed = ResolveNearestTownResponseSchema.safeParse(data);
      if (!parsed.success) {
        return err(
          new ValidationError(
            'Malformed response from town resolution service',
            parsed.error.message,
          ),
        );
      }

      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to resolve nearest town', caught));
    }
  }

  public async checkEligibility(
    lat: number,
    lng: number,
    accuracyM: number | null,
  ): Promise<Result<EligibilityResult, DomainError>> {
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return err(new ValidationError('Invalid GPS coordinates provided'));
    }

    try {
      const { data, error } = await this.client.rpc('check_eligibility', {
        p_lat: lat,
        p_lng: lng,
        p_accuracy_m: accuracyM,
        p_town_id: null,
      });

      if (error) {
        return err(mapPostgrestError(error, 'check_eligibility'));
      }

      const raw = (data ?? null) as Record<string, unknown> | null;
      if (raw === null || typeof raw !== 'object' || typeof raw.eligible !== 'boolean') {
        return err(new ValidationError('Malformed response from eligibility service'));
      }

      return ok({
        eligible: raw.eligible,
        reason: typeof raw.reason === 'string' ? raw.reason : null,
        distance_m: typeof raw.distance_m === 'number' ? raw.distance_m : null,
        radius_m: typeof raw.radius_m === 'number' ? raw.radius_m : null,
      });
    } catch (caught) {
      return err(new NetworkError('Failed to check delivery area', caught));
    }
  }

  public async listLaunchedTowns(): Promise<Result<Town[], DomainError>> {
    try {
      const { data, error } = await this.client
        .from('towns')
        .select('*')
        .eq('is_launched', true)
        .order('name', { ascending: true });

      if (error) {
        return err(mapPostgrestError(error, 'listLaunchedTowns'));
      }

      const towns: Town[] = [];
      for (const raw of (data ?? []) as RawTownRow[]) {
        const normalized = normalizeTownRow(raw);
        if (!normalized.ok) {
          return err(normalized.error);
        }
        towns.push(normalized.value);
      }

      return ok(towns);
    } catch (caught) {
      return err(new NetworkError('Failed to fetch launched towns', caught));
    }
  }

  public async getTownBySlug(slug: string): Promise<Result<Town, DomainError>> {
    const cleanSlug = slug.trim().toLowerCase();
    if (!cleanSlug) {
      return err(new ValidationError('Town slug is required'));
    }

    try {
      const { data, error } = await this.client
        .from('towns')
        .select('*')
        .eq('slug', cleanSlug)
        .eq('is_launched', true)
        .maybeSingle();

      if (error) {
        return err(mapPostgrestError(error, `Town "${cleanSlug}"`));
      }

      if (!data) {
        return err(new NotFoundError(`Town "${cleanSlug}" was not found or is not launched yet`));
      }

      return normalizeTownRow(data as RawTownRow);
    } catch (caught) {
      return err(new NetworkError(`Failed to load town "${cleanSlug}"`, caught));
    }
  }

  public async submitWaitlist(
    input: CreateTownWaitlistInput,
  ): Promise<Result<TownWaitlistEntry, DomainError>> {
    const validatedInput = CreateTownWaitlistInputSchema.safeParse(input);
    if (!validatedInput.success) {
      const firstIssue = validatedInput.error.issues[0];
      return err(
        new ValidationError(
          firstIssue?.message ?? 'Invalid waitlist submission',
          validatedInput.error.message,
        ),
      );
    }

    const payload = validatedInput.data;
    const locationWkt =
      payload.lat !== undefined && payload.lng !== undefined
        ? `POINT(${payload.lng} ${payload.lat})`
        : null;

    try {
      const entryId = crypto.randomUUID();
      const createdAt = new Date().toISOString();

      const { error } = await this.client.from('town_waitlist').insert({
        id: entryId,
        requested_town_name: payload.requestedTownName,
        state: payload.state && payload.state.length > 0 ? payload.state : null,
        location: locationWkt,
        contact_handle: payload.contactHandle,
        interest_type: payload.interestType,
      });

      if (error) {
        return err(mapPostgrestError(error, 'submitWaitlist'));
      }

      const parsed = TownWaitlistEntrySchema.safeParse({
        id: entryId,
        requested_town_name: payload.requestedTownName,
        state: payload.state && payload.state.length > 0 ? payload.state : null,
        contact_handle: payload.contactHandle,
        interest_type: payload.interestType,
        created_at: createdAt,
      });
      if (!parsed.success) {
        return err(
          new ValidationError('Unexpected waitlist response format', parsed.error.message),
        );
      }

      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to submit town waitlist request', caught));
    }
  }

  public async getTownFeatureFlags(townId: string): Promise<Result<FeatureFlag[], DomainError>> {
    if (!townId) {
      return err(new ValidationError('Town ID is required to read feature flags'));
    }

    try {
      const { data, error } = await this.client
        .from('feature_flags')
        .select('key, town_id, enabled, payload, updated_at')
        .or(`town_id.is.null,town_id.eq.${townId}`);

      if (error) {
        return err(mapPostgrestError(error, 'getTownFeatureFlags'));
      }

      const flags: FeatureFlag[] = [];
      for (const row of data ?? []) {
        const parsed = FeatureFlagSchema.safeParse(row);
        if (parsed.success) {
          flags.push(parsed.data);
        }
      }

      return ok(flags);
    } catch (caught) {
      return err(new NetworkError('Failed to load feature flags', caught));
    }
  }
}
