import { Navigate } from 'react-router-dom';
import { useTownContext } from '@/features/town-discovery';
import { AddressBookScreen } from './AddressBookScreen';

export function AddressBookPage() {
  const { activeTown, launchedTowns, isLoadingTowns } = useTownContext();
  const town = activeTown ?? launchedTowns[0] ?? null;
  if (!town) {
    return isLoadingTowns ? <p className="p-4 text-sm font-bold text-muted">Loading…</p> : <Navigate to="/home" replace />;
  }
  return <AddressBookScreen town={town} />;
}
