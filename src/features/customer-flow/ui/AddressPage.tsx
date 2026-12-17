import { Navigate } from 'react-router-dom';
import { useTownContext } from '@/features/town-discovery';
import { LoadingRegion, Skeleton } from '@/shared/ui/Skeleton';
import { AddressScreen } from '../ui/AddressScreen';

export function AddressPage() {
  const { activeTown, launchedTowns, isLoadingTowns } = useTownContext();
  const town = activeTown ?? launchedTowns[0] ?? null;

  if (!town) {
    if (isLoadingTowns) {
      return (
        <LoadingRegion label="Loading address…" className="space-y-3 p-4">
          <Skeleton className="h-14 w-full rounded-2xl" />
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-11 w-full rounded-xl" />
        </LoadingRegion>
      );
    }
    return <Navigate to="/home" replace />;
  }

  return <AddressScreen town={town} />;
}
