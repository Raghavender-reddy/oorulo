import { useParams } from 'react-router-dom';
import { useTownContext } from '@/features/town-discovery';
import { FoodMenuScreen } from '@/features/customer-flow/ui/FoodScreens';
import { LoadingRegion, ProductRowSkeleton, Skeleton } from '@/shared/ui/Skeleton';

/**
 * Food menu route. In the hub model every town has one Mana Oori-owned kitchen,
 * so the restaurant slug is resolved through the active town's hub.
 */
export function RestaurantMenuPage() {
  const { restaurantSlug } = useParams<{ restaurantSlug: string }>();
  const { activeTown, launchedTowns, isLoadingTowns } = useTownContext();
  const town = activeTown ?? launchedTowns[0] ?? null;

  if (!town) {
    return (
      <div className="space-y-3 p-4">
        {isLoadingTowns ? (
          <LoadingRegion label="Loading kitchen…" className="space-y-3">
            <div className="flex items-center gap-3 rounded-2xl border border-line bg-white p-3.5">
              <Skeleton className="h-14 w-14 shrink-0 rounded-2xl" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-1/2 rounded-full" />
                <Skeleton className="h-2.5 w-2/3 rounded-full" />
              </div>
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-8 w-24 rounded-full" />
              <Skeleton className="h-8 w-16 rounded-full" />
              <Skeleton className="h-8 w-20 rounded-full" />
            </div>
            <ProductRowSkeleton label="Loading menu…" imageClassName="h-20 w-20" withRegion={false} />
          </LoadingRegion>
        ) : (
          <div className="rounded-2xl border border-line bg-white p-6 text-center">
            <h1 className="text-base font-extrabold text-ink">Choose your town first</h1>
            <p className="mt-1 text-xs text-muted">
              Food is prepared by the Mana Oori kitchen in your town.
            </p>
          </div>
        )}
      </div>
    );
  }

  return <FoodMenuScreen town={town} restaurantSlug={restaurantSlug} />;
}
