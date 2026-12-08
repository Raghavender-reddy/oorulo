import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CreateShopInputSchema,
  ShopSchema,
  UpdateShopDetailsInputSchema,
  type CreateShopInput,
  type Shop,
  type UpdateShopDetailsInput,
} from '@/entities/shop';
import { extractGeoPoint } from '@/shared/lib/geo';
import {
  NetworkError,
  NotFoundError,
  ValidationError,
  err,
  mapPostgrestError,
  ok,
  type DomainError,
  type Result,
} from '@/shared/lib/result';
import type { IShopRepository, NearbyShopsQuery } from '@/shared/ports/IShopRepository';

function slugifyShopName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || 'shop'}-${suffix}`;
}

function normalizeShopRow(raw: Record<string, unknown>): Result<Shop, DomainError> {
  const coords = extractGeoPoint(raw);
  if (coords === null) {
    return err(new ValidationError('Shop location coordinates could not be parsed'));
  }

  const parsed = ShopSchema.safeParse({
    id: raw['id'],
    owner_id: raw['owner_id'],
    town_id: raw['town_id'],
    name: raw['name'],
    slug: raw['slug'],
    shop_kind: raw['shop_kind'] ?? 'RETAIL',
    category: raw['category'],
    description: raw['description'] ?? null,
    phone_whatsapp: raw['phone_whatsapp'],
    upi_id: raw['upi_id'] ?? null,
    address_line: raw['address_line'],
    landmark: raw['landmark'] ?? null,
    lat: coords.lat,
    lng: coords.lng,
    delivery_radius_meters: Number(raw['delivery_radius_meters']),
    min_order_paise: Number(raw['min_order_paise']),
    delivery_fee_paise:
      raw['delivery_fee_paise'] === null || raw['delivery_fee_paise'] === undefined
        ? null
        : Number(raw['delivery_fee_paise']),
    is_open: Boolean(raw['is_open']),
    is_verified: Boolean(raw['is_verified']),
    is_featured: Boolean(raw['is_featured']),
    featured_until: typeof raw['featured_until'] === 'string' ? raw['featured_until'] : null,
    cover_image_url: typeof raw['cover_image_url'] === 'string' ? raw['cover_image_url'] : null,
    avg_rating: Number(raw['avg_rating'] ?? 0),
    review_count: Number(raw['review_count'] ?? 0),
    distance_km: typeof raw['distance_km'] === 'number' ? raw['distance_km'] : undefined,
  });

  if (!parsed.success) {
    return err(new ValidationError('Invalid shop payload', parsed.error.message));
  }

  return ok(parsed.data);
}

export class SupabaseShopRepository implements IShopRepository {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  public async getNearbyShops(query: NearbyShopsQuery): Promise<Result<Shop[], DomainError>> {
    try {
      const { data, error } = await this.client.rpc('get_nearby_shops', {
        p_town_id: query.townId,
        p_lat: query.lat ?? null,
        p_lng: query.lng ?? null,
        p_radius_meters: query.radiusMeters ?? 10000,
        p_category: query.category && query.category !== 'All' ? query.category : null,
        p_shop_kind: query.shopKind ?? null,
        p_search: query.search ?? null,
      });

      if (error) {
        return err(mapPostgrestError(error, 'getNearbyShops'));
      }

      const shops: Shop[] = [];
      for (const item of (Array.isArray(data) ? data : []) as Record<string, unknown>[]) {
        const normalized = normalizeShopRow(item);
        if (!normalized.ok) {
          return err(normalized.error);
        }
        shops.push(normalized.value);
      }

      return ok(shops);
    } catch (caught) {
      return err(new NetworkError('Failed to fetch nearby shops', caught));
    }
  }

  public async getShopBySlug(townId: string, shopSlug: string): Promise<Result<Shop, DomainError>> {
    try {
      const { data, error } = await this.client
        .from('shops')
        .select('*')
        .eq('town_id', townId)
        .eq('slug', shopSlug)
        .is('deleted_at', null)
        .maybeSingle();

      if (error) {
        return err(mapPostgrestError(error, 'getShopBySlug'));
      }
      if (!data) {
        return err(new NotFoundError(`Shop "${shopSlug}" was not found in this town`));
      }

      return normalizeShopRow(data as Record<string, unknown>);
    } catch (caught) {
      return err(new NetworkError('Failed to load shop storefront', caught));
    }
  }

  public async listOwnedShops(ownerId: string): Promise<Result<Shop[], DomainError>> {
    try {
      const { data, error } = await this.client
        .from('shops')
        .select('*')
        .eq('owner_id', ownerId)
        .is('deleted_at', null)
        .order('created_at', { ascending: false });

      if (error) {
        return err(mapPostgrestError(error, 'listOwnedShops'));
      }

      const shops: Shop[] = [];
      for (const row of (data ?? []) as Record<string, unknown>[]) {
        const normalized = normalizeShopRow(row);
        if (normalized.ok) {
          shops.push(normalized.value);
        }
      }
      return ok(shops);
    } catch (caught) {
      return err(new NetworkError('Failed to fetch your shops', caught));
    }
  }

  public async listTownShopsForAdmin(townId: string): Promise<Result<Shop[], DomainError>> {
    try {
      const { data, error } = await this.client
        .from('shops')
        .select('*')
        .eq('town_id', townId)
        .is('deleted_at', null)
        .order('created_at', { ascending: false });

      if (error) {
        return err(mapPostgrestError(error, 'listTownShopsForAdmin'));
      }

      const shops: Shop[] = [];
      for (const row of (data ?? []) as Record<string, unknown>[]) {
        const normalized = normalizeShopRow(row);
        if (normalized.ok) {
          shops.push(normalized.value);
        }
      }
      return ok(shops);
    } catch (caught) {
      return err(new NetworkError('Failed to load town shops', caught));
    }
  }

  public async createShop(
    ownerId: string,
    input: CreateShopInput,
  ): Promise<Result<Shop, DomainError>> {
    const parsedInput = CreateShopInputSchema.safeParse(input);
    if (!parsedInput.success) {
      return err(
        new ValidationError(
          parsedInput.error.issues[0]?.message ?? 'Invalid shop details',
          parsedInput.error.message,
        ),
      );
    }

    const v = parsedInput.data;
    const slug = slugifyShopName(v.name);

    try {
      const { data, error } = await this.client
        .from('shops')
        .insert({
          owner_id: ownerId,
          town_id: v.townId,
          name: v.name,
          slug,
          shop_kind: v.shopKind,
          category: v.category,
          description: v.description || null,
          phone_whatsapp: v.phoneWhatsapp,
          upi_id: v.upiId || null,
          address_line: v.addressLine,
          landmark: v.landmark || null,
          location: `POINT(${v.lng} ${v.lat})`,
          delivery_radius_meters: v.deliveryRadiusMeters,
          min_order_paise: v.minOrderPaise,
          delivery_fee_paise: v.deliveryFeePaise ?? null,
          cover_image_url: v.coverImageUrl ?? null,
        })
        .select('*')
        .single();

      if (error) {
        return err(mapPostgrestError(error, 'createShop'));
      }

      return normalizeShopRow(data as Record<string, unknown>);
    } catch (caught) {
      return err(new NetworkError('Failed to register shop', caught));
    }
  }

  public async toggleShopOpen(shopId: string, isOpen: boolean): Promise<Result<Shop, DomainError>> {
    try {
      const { data, error } = await this.client
        .from('shops')
        .update({ is_open: isOpen })
        .eq('id', shopId)
        .select('*')
        .single();

      if (error) {
        return err(mapPostgrestError(error, 'toggleShopOpen'));
      }

      return normalizeShopRow(data as Record<string, unknown>);
    } catch (caught) {
      return err(new NetworkError('Failed to update shop status', caught));
    }
  }

  public async updateShopDetails(
    shopId: string,
    patch: UpdateShopDetailsInput,
  ): Promise<Result<Shop, DomainError>> {
    const parsedInput = UpdateShopDetailsInputSchema.safeParse(patch);
    if (!parsedInput.success) {
      return err(
        new ValidationError(
          parsedInput.error.issues[0]?.message ?? 'Invalid shop settings',
          parsedInput.error.message,
        ),
      );
    }

    const v = parsedInput.data;
    const updateBody: Record<string, unknown> = {};
    if (v.phoneWhatsapp !== undefined) updateBody['phone_whatsapp'] = v.phoneWhatsapp;
    if (v.upiId !== undefined) updateBody['upi_id'] = v.upiId || null;
    if (v.addressLine !== undefined) updateBody['address_line'] = v.addressLine;
    if (v.landmark !== undefined) updateBody['landmark'] = v.landmark || null;
    if (v.minOrderPaise !== undefined) updateBody['min_order_paise'] = v.minOrderPaise;
    if (v.deliveryFeePaise !== undefined) updateBody['delivery_fee_paise'] = v.deliveryFeePaise;
    if (v.deliveryRadiusMeters !== undefined) {
      updateBody['delivery_radius_meters'] = v.deliveryRadiusMeters;
    }

    try {
      const { data, error } = await this.client
        .from('shops')
        .update(updateBody)
        .eq('id', shopId)
        .select('*')
        .single();

      if (error) {
        return err(mapPostgrestError(error, 'updateShopDetails'));
      }

      return normalizeShopRow(data as Record<string, unknown>);
    } catch (caught) {
      return err(new NetworkError('Failed to update shop settings', caught));
    }
  }

  public async adminModerateShop(
    shopId: string,
    patch: { readonly isVerified?: boolean; readonly isFeatured?: boolean },
  ): Promise<Result<Shop, DomainError>> {
    try {
      const updateBody: Record<string, unknown> = {};
      if (patch.isVerified !== undefined) {
        updateBody['is_verified'] = patch.isVerified;
      }
      if (patch.isFeatured !== undefined) {
        updateBody['is_featured'] = patch.isFeatured;
        updateBody['featured_until'] = patch.isFeatured
          ? new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString()
          : null;
      }

      const { data, error } = await this.client
        .from('shops')
        .update(updateBody)
        .eq('id', shopId)
        .select('*')
        .single();

      if (error) {
        return err(mapPostgrestError(error, 'adminModerateShop'));
      }

      return normalizeShopRow(data as Record<string, unknown>);
    } catch (caught) {
      return err(new NetworkError('Failed to update shop moderation status', caught));
    }
  }
}
