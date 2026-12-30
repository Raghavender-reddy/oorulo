import type { ReactNode } from 'react';
import { useOnlineStatus } from '../model/useOnlineStatus';
import { OfflineScreen } from './OfflineScreen';

export interface OfflineGateProps {
  readonly children: ReactNode;
}

/**
 * R_Offline — global connectivity gate.
 * Shows the offline screen on any route while the network is unavailable and
 * restores the current route automatically when connectivity returns.
 */
export function OfflineGate({ children }: OfflineGateProps) {
  const { isOnline, recheck } = useOnlineStatus();

  return (
    <>
      <div className={isOnline ? undefined : 'hidden'} aria-hidden={!isOnline}>
        {children}
      </div>
      {!isOnline ? <OfflineScreen onRetry={recheck} /> : null}
    </>
  );
}
