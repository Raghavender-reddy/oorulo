import { X } from 'lucide-react';

export interface SignInFailScreenProps {
  readonly onTryAgain: () => void;
  readonly onClose?: () => void;
}

/**
 * R_SignInFail — Mana Oori sign-in failure screen.
 * Shown when Google OAuth cannot be started or an OAuth error returns to the app.
 */
export function SignInFailScreen({ onTryAgain, onClose }: SignInFailScreenProps) {
  return (
    <div className="relative mx-auto flex min-h-dvh w-full max-w-[560px] flex-col overflow-hidden bg-bg font-medium text-ink md:my-[max(2rem,calc(50dvh-260px))] md:min-h-[520px] md:max-w-lg md:rounded-[28px] md:border md:border-line md:shadow-xl">
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in"
          className="absolute top-4 right-4 z-30 flex h-9 w-9 items-center justify-center rounded-full bg-tint text-brand"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3.5 p-7 text-center">
        <span
          aria-hidden="true"
          className="flex h-[104px] w-[104px] flex-none items-center justify-center rounded-full bg-error text-[48px] font-extrabold text-white"
        >
          !
        </span>
        <h1 className="m-0 text-[22px] leading-7 font-extrabold">
          Could not sign you in
        </h1>
        <p className="m-0 text-sm leading-5 text-muted">
          Google did not respond. Your details are safe.
        </p>
      </div>

      <div className="flex flex-none flex-col gap-2 border-t border-line bg-white px-4 pt-2.5 pb-3.5">
        <button
          type="button"
          onClick={onTryAgain}
          className="flex h-[52px] w-full flex-none items-center justify-center rounded-2xl border-2 border-brand bg-brand text-[15px] leading-[normal] font-extrabold text-white"
        >
          Try again
        </button>
      </div>
    </div>
  );
}
