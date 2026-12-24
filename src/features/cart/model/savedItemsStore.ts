import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { ListingType } from '@/entities/listing';

export interface SavedListing {
  readonly listingId: string;
  readonly townSlug: string;
  readonly shopId: string;
  readonly shopSlug: string;
  readonly shopName: string;
  readonly title: string;
  readonly category: string;
  readonly listingType: ListingType;
  readonly pricePaise: number;
  readonly unitLabel: string;
  readonly imageUrl: string;
}

interface SavedItemsState {
  readonly savedItems: readonly SavedListing[];
  toggleSavedItem: (item: SavedListing) => void;
  isSaved: (listingId: string) => boolean;
}

export const useSavedItemsStore = create<SavedItemsState>()(
  persist(
    (set, get) => ({
      savedItems: [],
      toggleSavedItem: (item) => {
        const exists = get().savedItems.some((s) => s.listingId === item.listingId);
        set({
          savedItems: exists
            ? get().savedItems.filter((s) => s.listingId !== item.listingId)
            : [item, ...get().savedItems],
        });
      },
      isSaved: (listingId) => get().savedItems.some((s) => s.listingId === listingId),
    }),
    {
      name: 'oorulo-saved-items',
      storage: createJSONStorage(() => localStorage),
    },
  ),
);

if (typeof window !== 'undefined') {
  window.addEventListener('manaoori:signout', () => {
    useSavedItemsStore.setState({ savedItems: [] });
  });
}
