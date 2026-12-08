import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CreateListingInputSchema,
  ListingSchema,
  NearbyListingsResponseSchema,
  UpdateListingInputSchema,
  type CreateListingInput,
  type Listing,
  type NearbyListingsResponse,
  type UpdateListingInput,
} from '@/entities/listing';
import {
  NetworkError,
  ValidationError,
  err,
  mapPostgrestError,
  ok,
  type DomainError,
  type Result,
} from '@/shared/lib/result';
import type { IListingRepository, NearbyListingsQuery } from '@/shared/ports/IListingRepository';

export class SupabaseListingRepository implements IListingRepository {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  public async getNearbyListings(
    query: NearbyListingsQuery,
  ): Promise<Result<NearbyListingsResponse, DomainError>> {
    try {
      const { data, error } = await this.client.rpc('get_nearby_listings', {
        p_town_id: query.townId,
        p_lat: query.lat ?? null,
        p_lng: query.lng ?? null,
        p_radius_meters: query.radiusMeters ?? 10000,
        p_listing_type: query.listingType ?? null,
        p_category: query.category && query.category !== 'All' ? query.category : null,
        p_search: query.search ?? null,
        p_limit: query.limit ?? 30,
        p_offset: query.offset ?? 0,
      });

      if (error) {
        return err(mapPostgrestError(error, 'getNearbyListings'));
      }

      const parsed = NearbyListingsResponseSchema.safeParse(data);
      if (!parsed.success) {
        return err(
          new ValidationError('Malformed nearby listings response', parsed.error.message),
        );
      }

      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to load nearby listings', caught));
    }
  }

  public async listShopListings(
    shopId: string,
    includeUnavailable = false,
  ): Promise<Result<Listing[], DomainError>> {
    try {
      let req = this.client
        .from('listings')
        .select('*')
        .eq('shop_id', shopId)
        .is('deleted_at', null)
        .order('is_featured', { ascending: false })
        .order('created_at', { ascending: false });

      if (!includeUnavailable) {
        req = req.eq('is_available', true);
      }

      const { data, error } = await req;
      if (error) {
        return err(mapPostgrestError(error, 'listShopListings'));
      }

      const listings: Listing[] = [];
      for (const row of data ?? []) {
        const parsed = ListingSchema.safeParse(row);
        if (parsed.success) {
          listings.push(parsed.data);
        }
      }
      return ok(listings);
    } catch (caught) {
      return err(new NetworkError('Failed to load shop catalogue', caught));
    }
  }

  public async createListing(input: CreateListingInput): Promise<Result<Listing, DomainError>> {
    const parsedInput = CreateListingInputSchema.safeParse(input);
    if (!parsedInput.success) {
      return err(
        new ValidationError(
          parsedInput.error.issues[0]?.message ?? 'Invalid listing details',
          parsedInput.error.message,
        ),
      );
    }

    const v = parsedInput.data;

    try {
      const { data, error } = await this.client
        .from('listings')
        .insert({
          shop_id: v.shopId,
          town_id: v.townId,
          listing_type: v.listingType,
          title: v.title,
          description: v.description || null,
          category: v.category,
          price_paise: v.pricePaise,
          mrp_paise: v.mrpPaise ?? null,
          unit_label: v.unitLabel,
          stock_qty: v.listingType === 'SERVICE' ? 0 : v.stockQty,
          service_duration_mins:
            v.listingType === 'SERVICE' ? (v.serviceDurationMins ?? 45) : null,
          image_url: v.imageUrl ?? null,
        })
        .select('*')
        .single();

      if (error) {
        return err(mapPostgrestError(error, 'createListing'));
      }

      const parsed = ListingSchema.safeParse(data);
      if (!parsed.success) {
        return err(new ValidationError('Invalid listing response', parsed.error.message));
      }

      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to create listing', caught));
    }
  }

  public async updateListingAvailability(
    listingId: string,
    patch: { readonly isAvailable?: boolean; readonly stockQty?: number; readonly pricePaise?: number },
  ): Promise<Result<Listing, DomainError>> {
    const updateBody: Record<string, unknown> = {};
    if (patch.isAvailable !== undefined) {
      updateBody['is_available'] = patch.isAvailable;
    }
    if (patch.stockQty !== undefined) {
      updateBody['stock_qty'] = Math.max(0, Math.floor(patch.stockQty));
    }
    if (patch.pricePaise !== undefined) {
      updateBody['price_paise'] = Math.max(0, Math.floor(patch.pricePaise));
    }

    try {
      const { data, error } = await this.client
        .from('listings')
        .update(updateBody)
        .eq('id', listingId)
        .select('*')
        .single();

      if (error) {
        return err(mapPostgrestError(error, 'updateListingAvailability'));
      }

      const parsed = ListingSchema.safeParse(data);
      if (!parsed.success) {
        return err(new ValidationError('Invalid listing response', parsed.error.message));
      }
      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to update listing', caught));
    }
  }

  public async updateListing(
    listingId: string,
    patch: UpdateListingInput,
  ): Promise<Result<Listing, DomainError>> {
    const parsedInput = UpdateListingInputSchema.safeParse(patch);
    if (!parsedInput.success) {
      return err(
        new ValidationError(
          parsedInput.error.issues[0]?.message ?? 'Invalid listing details',
          parsedInput.error.message,
        ),
      );
    }

    const v = parsedInput.data;
    const updateBody: Record<string, unknown> = {};
    if (v.title !== undefined) updateBody['title'] = v.title;
    if (v.description !== undefined) updateBody['description'] = v.description || null;
    if (v.category !== undefined) updateBody['category'] = v.category;
    if (v.pricePaise !== undefined) updateBody['price_paise'] = v.pricePaise;
    if (v.mrpPaise !== undefined) updateBody['mrp_paise'] = v.mrpPaise;
    if (v.unitLabel !== undefined) updateBody['unit_label'] = v.unitLabel;
    if (v.stockQty !== undefined) updateBody['stock_qty'] = v.stockQty;
    if (v.serviceDurationMins !== undefined) updateBody['service_duration_mins'] = v.serviceDurationMins;
    if (v.isAvailable !== undefined) updateBody['is_available'] = v.isAvailable;

    try {
      const { data, error } = await this.client
        .from('listings')
        .update(updateBody)
        .eq('id', listingId)
        .select('*')
        .single();

      if (error) {
        return err(mapPostgrestError(error, 'updateListing'));
      }

      const parsed = ListingSchema.safeParse(data);
      if (!parsed.success) {
        return err(new ValidationError('Invalid listing response', parsed.error.message));
      }
      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to update listing', caught));
    }
  }

  public async archiveListing(listingId: string): Promise<Result<void, DomainError>> {
    try {
      const { error } = await this.client
        .from('listings')
        .update({ deleted_at: new Date().toISOString(), is_available: false })
        .eq('id', listingId);

      if (error) {
        return err(mapPostgrestError(error, 'archiveListing'));
      }
      return ok(undefined);
    } catch (caught) {
      return err(new NetworkError('Failed to archive listing', caught));
    }
  }
}
