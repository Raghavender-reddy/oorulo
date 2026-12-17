import { Navigate } from 'react-router-dom';
import { useTownContext } from '@/features/town-discovery';
import { LoadingRegion, Skeleton } from '@/shared/ui/Skeleton';
import { CartScreen } from '../ui/CartScreen';

/**
 * `/cart` entry point. Resolves the customer's town like the storefront does,
 * so a cart opened from the bottom nav always shows the right hub pricing.
 */
export function CartPage() {
  const { activeTown, launchedTowns, isLoadingTowns } = useTownContext();
  const town = activeTown ?? launchedTowns[0] ?? null;

  if (!town) {
    if (isLoadingTowns) {
      return (
        <LoadingRegion label="Loading cart…" className="space-y-3 p-4">
          <Skeleton className="h-14 w-full rounded-2xl" />
          <div className="space-y-2">
            {Array.from({ length: 2 }, (_, index) => (
              <div
                key={index}
                className="flex items-center gap-3 rounded-2xl border border-line bg-white p-3"
              >
                <Skeleton className="h-14 w-14 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-3 w-1/2 rounded-full" />
                  <Skeleton className="h-2.5 w-1/3 rounded-full" />
                </div>
                <Skeleton className="h-8 w-20 shrink-0 rounded-lg" />
              </div>
            ))}
          </div>
          <Skeleton className="h-36 w-full rounded-2xl" />
        </LoadingRegion>
      );
    }
    return <Navigate to="/home" replace />;
  }

  return <CartScreen town={town} />;
}
