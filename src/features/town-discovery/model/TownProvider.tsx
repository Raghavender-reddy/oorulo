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
import { isSupabaseConfigured } from '@/shared/lib/supabase';
import { useTownStore, type UserCoordinates } from './townStore';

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
  readonly userCoords: UserCoordinates | null;
  readonly geoStatus: GeoDiscoveryStatus;
  readonly geoErrorMessage: string | null;
  readonly isSwitcherOpen: boolean;
  readonly isWaitlistOpen: boolean;
  readonly supabaseConfigured: boolean;
  setSwitcherOpen: (open: boolean) => void;
  setWaitlistOpen: (open: boolean) => void;
  selectTown: (town: Town, distanceKm?: number | null) => void;
  resolveFromGps: () => Promise<ResolveNearestTownResult | null>;
  refetchTowns: () => Promise<void>;
}

const TownContext = createContext<TownContextValue | null>(null);

export interface TownProviderProps {
  readonly children: ReactNode;
}

export function TownProvider({ children }: TownProviderProps) {
  const configured = isSupabaseConfigured();
  const { selectedTown, distanceKm, userCoords, setSelectedTown, setUserCoords } =
    useTownStore();

  const [geoStatus, setGeoStatus] = useState<GeoDiscoveryStatus>('idle');
  const [geoErrorMessage, setGeoErrorMessage] = useState<string | null>(null);
  const [isSwitcherOpen, setSwitcherOpen] = useState(false);
  const [isWaitlistOpen, setWaitlistOpen] = useState(false);

  const townsQuery = useQuery({
    queryKey: ['towns', 'launched'],
    enabled: configured,
    staleTime: 1000 * 60 * 5,
    queryFn: async () => {
      const result = await townRepository.listLaunchedTowns();
      if (!result.ok) {
        throw result.error;
      }
      return result.value;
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
      | { readonly ok: true; readonly coords: UserCoordinates }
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
          enableHighAccuracy: false,
          timeout: 8000,
          maximumAge: 1000 * 60 * 5,
        },
      );
    });

    if (!positionResult.ok) {
      setGeoStatus(positionResult.denied ? 'denied' : 'error');
      setGeoErrorMessage(positionResult.message);
      return null;
    }

    setUserCoords(positionResult.coords);

    const rpcResult = await townRepository.resolveNearestTown(
      positionResult.coords.lat,
      positionResult.coords.lng,
    );

    if (!rpcResult.ok) {
      setGeoStatus('error');
      setGeoErrorMessage(rpcResult.error.message);
      return null;
    }

    const payload = rpcResult.value;
    if (payload.matched && payload.town) {
      setSelectedTown(payload.town, payload.distance_km);
      setGeoStatus('matched');
      return payload;
    }

    setGeoStatus('unmatched');
    return payload;
  }, [configured, setSelectedTown, setUserCoords]);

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
      userCoords,
      geoStatus,
      geoErrorMessage,
      isSwitcherOpen,
      isWaitlistOpen,
      supabaseConfigured: configured,
      setSwitcherOpen,
      setWaitlistOpen,
      selectTown,
      resolveFromGps,
      refetchTowns,
    }),
    [
      townsQuery.data,
      townsQuery.isLoading,
      townsQuery.error,
      selectedTown,
      distanceKm,
      userCoords,
      geoStatus,
      geoErrorMessage,
      isSwitcherOpen,
      isWaitlistOpen,
      configured,
      selectTown,
      resolveFromGps,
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
