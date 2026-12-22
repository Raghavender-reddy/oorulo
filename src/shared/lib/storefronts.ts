import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Town } from '@/entities/town';
import { useTownContext } from '@/features/town-discovery';
import { DEFAULT_PLATFORM_CONFIG } from './platformConfig';
import { getSupabaseClient, isSupabaseConfigured } from './supabase';

export interface StorefrontTownInput {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly state: string;
  readonly is_launched: boolean;
}

export interface HubShopInput {
  readonly id: string;
  readonly town_id: string;
  readonly name: string;
  readonly is_open: boolean;
}

export interface WarehouseInput {
  readonly id: string;
  readonly town_id: string | null;
  readonly code: string;
  readonly name: string;
  readonly is_operational: boolean;
}

export interface StorefrontOption {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly state: string;
  readonly isLaunched: boolean;
  readonly isOperating: boolean;
  readonly hubId: string | null;
  readonly hubName: string | null;
  readonly hubOpen: boolean | null;
  readonly warehouseId: string | null;
  readonly warehouseCode: string | null;
  readonly warehouseName: string | null;
  readonly town: Town | null;
}

/**
 * Resolves the single warehouse ID belonging to a given town.
 */
export async function resolveTownWarehouseId(
  client: SupabaseClient,
  townId: string | null | undefined,
): Promise<string | null> {
  if (!townId) return null;
  const { data } = await client
    .from('warehouses')
    .select('id')
    .eq('town_id', townId)
    .order('is_operational', { ascending: false })
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  return (data as { id?: string } | null)?.id ?? null;
}

/**
 * Resolves all towns into storefront options where operating storefronts (launched
 * and backed by an active hub shop, prioritizing the pilot town like Makthal)
 * come first and non-operating towns are marked disabled.
 */
export function resolveStorefronts(params: {
  readonly dbTowns: readonly StorefrontTownInput[];
  readonly hubShops: readonly HubShopInput[];
  readonly warehouses?: readonly WarehouseInput[];
  readonly launchedTowns: readonly Town[];
  readonly activeTown: Town | null;
  readonly pilotTownId?: string | null;
}): {
  readonly storefronts: readonly StorefrontOption[];
  readonly defaultStorefront: StorefrontOption | null;
  readonly currentStorefront: StorefrontOption | null;
} {
  const pilotId = params.pilotTownId || DEFAULT_PLATFORM_CONFIG.pilotTownId;
  const launchedById = new Map(params.launchedTowns.map((t) => [t.id, t]));
  const hubByTownId = new Map(params.hubShops.map((h) => [h.town_id, h]));
  const warehouseByTownId = new Map<string, WarehouseInput>();
  for (const wh of params.warehouses ?? []) {
    if (!wh.town_id) continue;
    const prev = warehouseByTownId.get(wh.town_id);
    if (!prev || (wh.is_operational && !prev.is_operational)) {
      warehouseByTownId.set(wh.town_id, wh);
    }
  }
  const hasHubData = params.hubShops.length > 0;

  let options: StorefrontOption[];
  if (params.dbTowns.length > 0) {
    options = params.dbTowns.map((t) => {
      const hub = hubByTownId.get(t.id) ?? null;
      const wh = warehouseByTownId.get(t.id) ?? null;
      const isOperating = t.is_launched && (hasHubData ? hub !== null : true);
      return {
        id: t.id,
        name: t.name,
        slug: t.slug,
        state: t.state,
        isLaunched: t.is_launched,
        isOperating,
        hubId: hub?.id ?? null,
        hubName: hub?.name ?? null,
        hubOpen: hub ? hub.is_open : null,
        warehouseId: wh?.id ?? null,
        warehouseCode: wh?.code ?? null,
        warehouseName: wh?.name ?? null,
        town: launchedById.get(t.id) ?? null,
      };
    });
  } else {
    const fallbackList: Town[] =
      params.launchedTowns.length > 0
        ? [...params.launchedTowns]
        : params.activeTown
          ? [params.activeTown]
          : [];
    options = fallbackList.map((t) => {
      const hub = hubByTownId.get(t.id) ?? null;
      const wh = warehouseByTownId.get(t.id) ?? null;
      return {
        id: t.id,
        name: t.name,
        slug: t.slug,
        state: t.state,
        isLaunched: t.is_launched ?? true,
        isOperating: hasHubData ? hub !== null : true,
        hubId: hub?.id ?? null,
        hubName: hub?.name ?? null,
        hubOpen: hub ? hub.is_open : null,
        warehouseId: wh?.id ?? null,
        warehouseCode: wh?.code ?? null,
        warehouseName: wh?.name ?? null,
        town: t,
      };
    });
  }

  const sorted = [...options].sort((a, b) => {
    if (a.isOperating !== b.isOperating) return a.isOperating ? -1 : 1;
    if (a.id === pilotId && b.id !== pilotId) return -1;
    if (b.id === pilotId && a.id !== pilotId) return 1;
    return a.name.localeCompare(b.name);
  });

  const operatingList = sorted.filter((o) => o.isOperating);
  const defaultStorefront = operatingList[0] ?? sorted[0] ?? null;

  const activeMatch = params.activeTown
    ? sorted.find((o) => o.id === params.activeTown?.id) ?? null
    : null;
  const currentStorefront =
    activeMatch && (activeMatch.isOperating || operatingList.length === 0)
      ? activeMatch
      : defaultStorefront;

  return {
    storefronts: sorted,
    defaultStorefront,
    currentStorefront,
  };
}

const EMPTY_TOWNS: readonly Town[] = [];

export function useOperatingStorefronts() {
  const configured = isSupabaseConfigured();
  const townCtx = useTownContext() as Partial<ReturnType<typeof useTownContext>>;
  const activeTown = townCtx.activeTown ?? null;
  const launchedTowns = townCtx.launchedTowns ?? EMPTY_TOWNS;
  const selectTown = townCtx.selectTown;

  const storefrontMetaQuery = useQuery({
    queryKey: ['admin-storefronts'],
    enabled: configured,
    staleTime: 1000 * 60,
    queryFn: async () => {
      const client = getSupabaseClient();
      const [townsRes, hubsRes, warehousesRes, pilotRes] = await Promise.all([
        client
          .from('towns')
          .select('id, name, slug, state, is_launched')
          .order('name', { ascending: true }),
        client
          .from('shops')
          .select('id, town_id, name, is_open')
          .eq('is_hub', true)
          .is('deleted_at', null),
        client
          .from('warehouses')
          .select('id, town_id, code, name, is_operational'),
        client
          .from('platform_settings')
          .select('value')
          .eq('key', 'pilot_town_id')
          .limit(1),
      ]);

      const pilotRaw = Array.isArray(pilotRes.data)
        ? (pilotRes.data[0] as { value?: unknown } | undefined)?.value
        : undefined;
      const pilotTownId =
        typeof pilotRaw === 'string' && pilotRaw.trim().length > 0
          ? pilotRaw.trim()
          : DEFAULT_PLATFORM_CONFIG.pilotTownId;

      return {
        dbTowns: (townsRes.data ?? []) as StorefrontTownInput[],
        hubShops: (hubsRes.data ?? []) as HubShopInput[],
        warehouses: (warehousesRes.data ?? []) as WarehouseInput[],
        pilotTownId,
      };
    },
  });

  const resolved = useMemo(
    () =>
      resolveStorefronts({
        dbTowns: storefrontMetaQuery.data?.dbTowns ?? [],
        hubShops: storefrontMetaQuery.data?.hubShops ?? [],
        warehouses: storefrontMetaQuery.data?.warehouses ?? [],
        launchedTowns,
        activeTown,
        pilotTownId: storefrontMetaQuery.data?.pilotTownId,
      }),
    [
      storefrontMetaQuery.data?.dbTowns,
      storefrontMetaQuery.data?.hubShops,
      storefrontMetaQuery.data?.warehouses,
      storefrontMetaQuery.data?.pilotTownId,
      launchedTowns,
      activeTown,
    ],
  );

  // If the stored activeTown is unset or points to a non-operating storefront while
  // a working storefront exists, default to the working storefront (e.g. Makthal).
  const hasDbTowns = (storefrontMetaQuery.data?.dbTowns.length ?? 0) > 0;
  useEffect(() => {
    if (!hasDbTowns || !selectTown) return;
    const def = resolved.defaultStorefront;
    if (!def?.town || !def.isOperating) return;
    const activeInList = activeTown
      ? resolved.storefronts.find((s) => s.id === activeTown.id)
      : null;
    if (!activeInList || !activeInList.isOperating) {
      selectTown(def.town);
    }
  }, [hasDbTowns, selectTown, resolved.defaultStorefront, resolved.storefronts, activeTown]);

  return {
    ...resolved,
    isLoading: storefrontMetaQuery.isLoading,
    selectStorefront: (option: StorefrontOption) => {
      if (!option.isOperating || !option.town) return;
      selectTown?.(option.town);
    },
  };
}
