import type {
  CreateListingInput,
  Listing,
  ListingType,
  NearbyListingsResponse,
  UpdateListingInput,
} from '@/entities/listing';
import type { DomainError, Result } from '@/shared/lib/result';

export interface NearbyListingsQuery {
  readonly townId: string;
  readonly lat?: number;
  readonly lng?: number;
  readonly radiusMeters?: number;
  readonly listingType?: ListingType;
  readonly category?: string;
  readonly search?: string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface IListingRepository {
  getNearbyListings(
    query: NearbyListingsQuery,
  ): Promise<Result<NearbyListingsResponse, DomainError>>;
  listShopListings(shopId: string, includeUnavailable?: boolean): Promise<Result<Listing[], DomainError>>;
  createListing(input: CreateListingInput): Promise<Result<Listing, DomainError>>;
  updateListingAvailability(
    listingId: string,
    patch: { readonly isAvailable?: boolean; readonly stockQty?: number; readonly pricePaise?: number },
  ): Promise<Result<Listing, DomainError>>;
  updateListing(listingId: string, patch: UpdateListingInput): Promise<Result<Listing, DomainError>>;
  archiveListing(listingId: string): Promise<Result<void, DomainError>>;
}
