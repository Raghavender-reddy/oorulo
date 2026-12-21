import { useQuery } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { ResolveNearestTownResult, Town } from '@/entities/town';
import { townRepository } from '@/shared/config/container';
import { DEFAULT_PLATFORM_CONFIG } from '@/shared/lib/platformConfig';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import { useTownStore, type DeliveryPin, type UserCoordinates } from './townStore';

export type GeoDiscoveryStatus =
  | 'idle'
  | 'locating'
  | 'matched'
  | 'unmatched'
  | 'denied'
  | 'error';

export interface TownContextValue {
  readonly launchedTowns: readonly Town[];
  readonly isLoadingTowns: boolean;
  readonly townsError: string | null;
  readonly activeTown: Town | null;
  readonly distanceKm: number | null;
  /** Delivery radius (km) reported by the server on the last GPS check. */
  readonly radiusKm: number | null;
  readonly userCoords: UserCoordinates | null;
  /** Set when the customer picked a place in the town instead of using GPS. */
  readonly deliveryPin: DeliveryPin | null;
  /** The visitor has been through the delivery-area check (GPS or a chosen place). */
  readonly areaChecked: boolean;
  readonly geoStatus: GeoDiscoveryStatus;
  readonly geoErrorMessage: string | null;
  readonly isSwitcherOpen: boolean;
  readonly isWaitlistOpen: boolean;
  readonly supabaseConfigured: boolean;
  setSwitcherOpen: (open: boolean) => void;
  setWaitlistOpen: (open: boolean) => void;
  selectTown: (town: Town, distanceKm?: number | null) => void;
  resolveFromGps: () => Promise<ResolveNearestTownResult | null>;
  /** Check a map pin against the hub radius; saves it as the delivery place when inside. */
  confirmDeliveryPin: (lat: number, lng: number, label?: string | null) => Promise<'ok' | 'far' | 'error'>;
  clearDeliveryPin: () => void;
  refetchTowns: () => Promise<void>;
}

const TownContext = createContext<TownContextValue | null>(null);

export interface TownProviderProps {
  readonly children: ReactNode;
}

export function TownProvider({ children }: TownProviderProps) {
  const configured = isSupabaseConfigured();
  const {
    selectedTown,
    distanceKm,
    userCoords,
    deliveryPin,
    areaChecked,
    markAreaChecked,
    setDeliveryPin,
    setSelectedTown,
    setUserCoords,
  } = useTownStore();

  const [geoStatus, setGeoStatus] = useState<GeoDiscoveryStatus>('idle');
  const [geoErrorMessage, setGeoErrorMessage] = useState<string | null>(null);
  const [isSwitcherOpen, setSwitcherOpen] = useState(false);
  const [isWaitlistOpen, setWaitlistOpen] = useState(false);
  const [radiusKm, setRadiusKm] = useState<number | null>(null);

  const townsQuery = useQuery({
    queryKey: ['towns', 'launched'],
    enabled: configured,
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const result = await townRepository.listLaunchedTowns();
      if (!result.ok) {
        throw result.error;
      }
      const towns = result.value;
      if (towns.length <= 1) return towns;

      try {
        const client = getSupabaseClient();
        const [hubsRes, pilotRes] = await Promise.all([
          client.from('shops').select('town_id').eq('is_hub', true).is('deleted_at', null),
          client.from('platform_settings').select('value').eq('key', 'pilot_town_id').limit(1),
        ]);
        const hubTownIds = new Set(
          ((hubsRes.data ?? []) as Array<{ town_id?: string }>)
            .map((h) => h.town_id)
            .filter((id): id is string => Boolean(id)),
        );
        const pilotRaw = Array.isArray(pilotRes.data)
          ? (pilotRes.data[0] as { value?: unknown } | undefined)?.value
          : undefined;
        const pilotTownId =
          typeof pilotRaw === 'string' && pilotRaw.trim().length > 0
            ? pilotRaw.trim()
            : DEFAULT_PLATFORM_CONFIG.pilotTownId;

        return [...towns].sort((a, b) => {
          const aHub = hubTownIds.has(a.id);
          const bHub = hubTownIds.has(b.id);
          if (aHub !== bHub) return aHub ? -1 : 1;
          if (a.id === pilotTownId && b.id !== pilotTownId) return -1;
          if (b.id === pilotTownId && a.id !== pilotTownId) return 1;
          return a.name.localeCompare(b.name);
        });
      } catch {
        return towns;
      }
    },
  });

  const selectTown = useCallback(
    (town: Town, nextDistanceKm: number | null = null) => {
      setSelectedTown(town, nextDistanceKm);
    },
    [setSelectedTown],
  );

  const resolveFromGps = useCallback(async (): Promise<ResolveNearestTownResult | null> => {
    if (!configured) {
      setGeoStatus('error');
      setGeoErrorMessage(
        'Supabase environment variables are not configured yet. Configure .env to enable live geo-discovery.',
      );
      return null;
    }

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGeoStatus('error');
      setGeoErrorMessage('GPS location is not supported on this browser. Please select your town manually.');
      return null;
    }

    setGeoStatus('locating');
    setGeoErrorMessage(null);

    const positionResult = await new Promise<
      | { readonly ok: true; readonly coords: UserCoordinates; readonly accuracyM: number | null }
      | { readonly ok: false; readonly denied: boolean; readonly message: string }
    >((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          resolve({
            ok: true,
            coords: {
              lat: position.coords.latitude,
              lng: position.coords.longitude,
            },
            accuracyM: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
          });
        },
        (geoError) => {
          if (geoError.code === geoError.PERMISSION_DENIED) {
            resolve({
              ok: false,
              denied: true,
              message: 'Location permission was declined. Pick a launched town below or request yours.',
            });
            return;
          }
          resolve({
            ok: false,
            denied: false,
            message: 'Could not determine your GPS coordinates. Please select your town manually.',
          });
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 0,
        },
      );
    });

    if (!positionResult.ok) {
      setGeoStatus(positionResult.denied ? 'denied' : 'error');
      setGeoErrorMessage(positionResult.message);
      return null;
    }

    setUserCoords(positionResult.coords);

    // The server decides: distance to the hub vs the hub's delivery radius
    // (hub shop radius, falling back to platform_settings), same as order placing.
    const eligibilityResult = await townRepository.checkEligibility(
      positionResult.coords.lat,
      positionResult.coords.lng,
      positionResult.accuracyM,
    );

    if (!eligibilityResult.ok) {
      setGeoStatus('error');
      setGeoErrorMessage(eligibilityResult.error.message);
      return null;
    }

    const eligibility = eligibilityResult.value;
    setRadiusKm(eligibility.radius_m !== null ? eligibility.radius_m / 1000 : null);

    if (eligibility.reason === 'weak_fix') {
      setGeoStatus('error');
      setGeoErrorMessage(
        'We could not get a precise GPS fix. Move to an open spot, switch on high accuracy and retry.',
      );
      return null;
    }

    let towns: readonly Town[] = townsQuery.data ?? [];
    if (towns.length === 0) {
      const listed = await townRepository.listLaunchedTowns();
      towns = listed.ok ? listed.value : [];
    }

    // Outside opening hours or a paused hub still means the address is inside the area.
    const insideArea =
      eligibility.eligible ||
      eligibility.reason === 'outside_hours' ||
      eligibility.reason === 'paused';
    const town = towns[0] ?? null;
    const distanceKmValue =
      eligibility.distance_m !== null ? Math.round(eligibility.distance_m / 10) / 100 : null;

    const payload: ResolveNearestTownResult =
      insideArea && town
        ? {
            matched: true,
            town,
            distance_km: distanceKmValue,
            all_launched_towns: [...towns],
          }
        : {
            matched: false,
            town: null,
            distance_km: distanceKmValue,
            all_launched_towns: [...towns],
          };

    if (payload.matched && payload.town) {
      setSelectedTown(payload.town, payload.distance_km);
      setDeliveryPin(null);
      markAreaChecked();
      setGeoStatus('matched');
      return payload;
    }

    setGeoStatus('unmatched');
    return payload;
  }, [configured, markAreaChecked, setDeliveryPin, setSelectedTown, setUserCoords, townsQuery.data]);

  const confirmDeliveryPin = useCallback(
    async (lat: number, lng: number, label: string | null = null): Promise<'ok' | 'far' | 'error'> => {
      setGeoErrorMessage(null);
      // A map pin has no GPS accuracy; 0 tells the server this is a chosen place.
      const result = await townRepository.checkEligibility(lat, lng, 0);
      if (!result.ok) {
        setGeoErrorMessage(result.error.message);
        return 'error';
      }
      const eligibility = result.value;
      setRadiusKm(eligibility.radius_m !== null ? eligibility.radius_m / 1000 : null);

      const insideArea =
        eligibility.eligible ||
        eligibility.reason === 'outside_hours' ||
        eligibility.reason === 'paused';
      if (!insideArea) {
        return eligibility.reason === 'outside_area' ? 'far' : 'error';
      }

      let towns: readonly Town[] = townsQuery.data ?? [];
      if (towns.length === 0) {
        const listed = await townRepository.listLaunchedTowns();
        towns = listed.ok ? listed.value : [];
      }
      const town = towns[0] ?? null;
      if (!town) {
        setGeoErrorMessage('Mana Oori is not available in this town yet.');
        return 'error';
      }

      setSelectedTown(town, null);
      setDeliveryPin({ lat, lng, label });
      markAreaChecked();
      return 'ok';
    },
    [markAreaChecked, setDeliveryPin, setSelectedTown, townsQuery.data],
  );

  const clearDeliveryPin = useCallback(() => setDeliveryPin(null), [setDeliveryPin]);

  const refetchTowns = useCallback(async () => {
    await townsQuery.refetch();
  }, [townsQuery]);

  const value = useMemo<TownContextValue>(
    () => ({
      launchedTowns: townsQuery.data ?? [],
      isLoadingTowns: townsQuery.isLoading,
      townsError: townsQuery.error instanceof Error ? townsQuery.error.message : null,
      activeTown: selectedTown,
      distanceKm,
      radiusKm,
      userCoords,
      deliveryPin,
      areaChecked,
      geoStatus,
      geoErrorMessage,
      isSwitcherOpen,
      isWaitlistOpen,
      supabaseConfigured: configured,
      setSwitcherOpen,
      setWaitlistOpen,
      selectTown,
      resolveFromGps,
      confirmDeliveryPin,
      clearDeliveryPin,
      refetchTowns,
    }),
    [
      townsQuery.data,
      townsQuery.isLoading,
      townsQuery.error,
      selectedTown,
      distanceKm,
      radiusKm,
      userCoords,
      deliveryPin,
      areaChecked,
      geoStatus,
      geoErrorMessage,
      isSwitcherOpen,
      isWaitlistOpen,
      configured,
      selectTown,
      resolveFromGps,
      confirmDeliveryPin,
      clearDeliveryPin,
      refetchTowns,
    ],
  );

  return <TownContext.Provider value={value}>{children}</TownContext.Provider>;
}

export function useTownContext(): TownContextValue {
  const ctx = useContext(TownContext);
  if (!ctx) {
    throw new Error('useTownContext must be used inside a TownProvider');
  }
  return ctx;
}
