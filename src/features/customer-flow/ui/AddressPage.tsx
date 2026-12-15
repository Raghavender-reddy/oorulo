import { Navigate } from 'react-router-dom';
import { useTownContext } from '@/features/town-discovery';
import { AddressScreen } from '../ui/AddressScreen';

export function AddressPage() {
  const { activeTown, launchedTowns, isLoadingTowns } = useTownContext();
  const town = activeTown ?? launchedTowns[0] ?? null;

  if (!town) {
    if (isLoadingTowns) {
      return (
        <div className="space-y-3 p-4">
          <div className="h-12 animate-pulse rounded-2xl bg-white" />
          <div className="h-40 animate-pulse rounded-2xl bg-white" />
        </div>
      );
    }
    return <Navigate to="/home" replace />;
  }

  return <AddressScreen town={town} />;
}
