import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Town } from '@/entities/town';

export interface UserCoordinates {
  readonly lat: number;
  readonly lng: number;
}

export interface DeliveryPin {
  readonly lat: number;
  readonly lng: number;
  readonly label: string | null;
}

interface TownStoreState {
  readonly selectedTown: Town | null;
  readonly distanceKm: number | null;
  readonly userCoords: UserCoordinates | null;
  /** Place in the town chosen on the map when the customer orders for someone else. */
  readonly deliveryPin: DeliveryPin | null;
  /** True once the delivery area was verified (GPS inside the area, or a pin was confirmed). */
  readonly areaChecked: boolean;
  markAreaChecked: () => void;
  setDeliveryPin: (pin: DeliveryPin | null) => void;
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
      deliveryPin: null,
      areaChecked: false,
      markAreaChecked: () => set({ areaChecked: true }),
      setDeliveryPin: (pin) => set({ deliveryPin: pin }),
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
      name: 'oorulo-town-storage',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        selectedTown: state.selectedTown,
        distanceKm: state.distanceKm,
        userCoords: state.userCoords,
        deliveryPin: state.deliveryPin,
        areaChecked: state.areaChecked,
      }),
    },
  ),
);
