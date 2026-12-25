import { ResetPasswordGate } from '@/features/auth/ui/ResetPasswordGate';
import { OfflineGate } from '@/features/offline';
import { AppProviders } from './providers/AppProviders';
import { AppRouter } from './router/AppRouter';

export function App() {
  return (
    <AppProviders>
      <OfflineGate>
        <AppRouter />
        <ResetPasswordGate />
      </OfflineGate>
    </AppProviders>
  );
}
