import { useState } from 'react';

export interface OfflineScreenProps {
  readonly onRetry: () => boolean;
}

/**
 * R_Offline — Mana Oori no internet screen.
 * Full-screen replacement so a connectivity drop never leaves a blank screen.
 */
export function OfflineScreen({ onRetry }: OfflineScreenProps) {
  const [retryMessage, setRetryMessage] = useState('');

  const handleRetry = () => {
    if (onRetry()) {
      setRetryMessage('');
      return;
    }
    setRetryMessage('Still offline. Check your connection and try again.');
  };

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[390px] flex-col overflow-hidden bg-bg font-medium text-ink md:my-[max(2rem,calc(50dvh-260px))] md:min-h-[520px] md:max-w-lg md:rounded-[28px] md:border md:border-line md:shadow-xl">
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3.5 p-7 text-center">
        <span
          aria-hidden="true"
          className="flex h-[104px] w-[104px] flex-none items-center justify-center rounded-full bg-disabled text-[48px] font-extrabold text-ink"
        >
          ⌁
        </span>
        <h1 className="m-0 text-[22px] leading-7 font-extrabold">
          No internet connection
        </h1>
        <p className="m-0 text-sm leading-5 text-muted">
          Check mobile data or Wi-Fi. Your cart is saved on this phone.
        </p>
      </div>

      <div className="flex flex-none flex-col gap-2 border-t border-line bg-white px-4 pt-2.5 pb-3.5">
        <button
          type="button"
          onClick={handleRetry}
          className="flex h-[52px] w-full flex-none items-center justify-center rounded-2xl border-2 border-brand bg-brand text-[15px] leading-[normal] font-extrabold text-white"
        >
          Retry
        </button>
        <span role="status" aria-live="polite" className="sr-only">
          {retryMessage}
        </span>
      </div>
    </div>
  );
}
