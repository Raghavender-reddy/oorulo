import type {
  CreateShopInput,
  Shop,
  ShopKind,
  UpdateShopDetailsInput,
} from '@/entities/shop';
import type { DomainError, Result } from '@/shared/lib/result';

export interface NearbyShopsQuery {
  readonly townId: string;
  readonly lat?: number;
  readonly lng?: number;
  readonly radiusMeters?: number;
  readonly category?: string;
  readonly shopKind?: ShopKind;
  readonly search?: string;
}

export interface IShopRepository {
  getNearbyShops(query: NearbyShopsQuery): Promise<Result<Shop[], DomainError>>;
  getShopBySlug(townId: string, shopSlug: string): Promise<Result<Shop, DomainError>>;
  listOwnedShops(ownerId: string): Promise<Result<Shop[], DomainError>>;
  listTownShopsForAdmin(townId: string): Promise<Result<Shop[], DomainError>>;
  createShop(ownerId: string, input: CreateShopInput): Promise<Result<Shop, DomainError>>;
  toggleShopOpen(shopId: string, isOpen: boolean): Promise<Result<Shop, DomainError>>;
  updateShopDetails(shopId: string, patch: UpdateShopDetailsInput): Promise<Result<Shop, DomainError>>;
  adminModerateShop(
    shopId: string,
    patch: { readonly isVerified?: boolean; readonly isFeatured?: boolean },
  ): Promise<Result<Shop, DomainError>>;
}
