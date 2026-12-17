import { useCallback, useEffect, useState } from 'react';

function readOnlineStatus(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

/**
 * Tracks browser connectivity using the online/offline events.
 * Returns a manual recheck used by the R_Offline Retry button.
 */
export function useOnlineStatus(): {
  readonly isOnline: boolean;
  readonly recheck: () => boolean;
} {
  const [isOnline, setIsOnline] = useState<boolean>(readOnlineStatus);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    setIsOnline(readOnlineStatus());

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const recheck = useCallback(() => {
    const next = readOnlineStatus();
    setIsOnline(next);
    return next;
  }, []);

  return { isOnline, recheck };
}
