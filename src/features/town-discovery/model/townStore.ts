import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Town } from '@/entities/town';

export interface UserCoordinates {
  readonly lat: number;
  readonly lng: number;
}

interface TownStoreState {
  readonly selectedTown: Town | null;
  readonly distanceKm: number | null;
  readonly userCoords: UserCoordinates | null;
  setSelectedTown: (town: Town, distanceKm?: number | null) => void;
  setUserCoords: (coords: UserCoordinates) => void;
  clearTown: () => void;
}

export const useTownStore = create<TownStoreState>()(
  persist(
    (set) => ({
      selectedTown: null,
      distanceKm: null,
      userCoords: null,
      setSelectedTown: (town, distanceKm = null) =>
        set({
          selectedTown: town,
          distanceKm,
        }),
      setUserCoords: (coords) =>
        set({
          userCoords: coords,
        }),
      clearTown: () =>
        set({
          selectedTown: null,
          distanceKm: null,
        }),
    }),
    {
      name: 'townmarket-town-storage',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        selectedTown: state.selectedTown,
        distanceKm: state.distanceKm,
        userCoords: state.userCoords,
      }),
    },
  ),
);
