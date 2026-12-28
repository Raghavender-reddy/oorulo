import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isAndroidWebView, isNativeApp, nativeBridgeSummary } from '@/shared/lib/nativeApp';
import { formatPaiseToInr } from '@/shared/lib/format';
import { formatServiceHoursRange, usePlatformConfig } from '@/shared/lib/platformConfig';
import { Spinner } from '@/shared/ui/Spinner';
import { useAuth } from '../model/AuthProvider';
import { SignInFailScreen } from './SignInFailScreen';
import { CustomerAuthForm } from './CustomerAuthForm';
import { CustomerSignInSheet } from './CustomerSignInSheet';
import { StaffSignInSheet } from './StaffSignInSheet';

type SignInStep = 'idle' | 'busy' | 'ok' | 'cancel' | 'fail';

function readOAuthState(): SignInStep {
  if (typeof window === 'undefined') {
    return 'idle';
  }

  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(
    window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash,
  );
  const errorCode = query.get('error') ?? hash.get('error');

  if (!errorCode) {
    return 'idle';
  }

  if (errorCode === 'access_denied') {
    return 'cancel';
  }

  return 'fail';
}

export interface SignInScreenProps {
  readonly variant?: 'page' | 'modal';
  readonly onClose?: () => void;
  readonly onContinue?: () => void;
  /** When set, a "Just browse" button lets guests skip sign-in. */
  readonly onBrowse?: () => void;
  /** Staff sign-in link is hidden from customers unless this is true. */
  readonly showStaffLink?: boolean;
  /** Google is the main sign in; phone or email is the second option. */
  readonly showGoogle?: boolean;
  readonly initialStaffMode?: 'signin' | 'signup' | null;
}

/**
 * R_SignIn — Mana Oori Google sign-in screen.
 * Also used inside AuthModal so every customer sign-in surface shares one flow.
 */
export function SignInScreen({
  variant = 'page',
  onClose,
  onContinue,
  onBrowse,
  showStaffLink = false,
  showGoogle = true,
  initialStaffMode = null,
}: SignInScreenProps) {
  const { user, signInWithGoogle } = useAuth();
  const platformConfig = usePlatformConfig();
  const [step, setStep] = useState<SignInStep>(() =>
    user ? 'ok' : readOAuthState(),
  );
  const [sheet, setSheet] = useState<'staff' | 'customer' | null>(() =>
    !user && initialStaffMode ? 'staff' : null,
  );
  const [staffMode, setStaffMode] = useState<'signin' | 'signup'>(
    initialStaffMode ?? 'signin',
  );

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const url = new URL(window.location.href);
    let changed = false;
    for (const key of ['error', 'error_code', 'error_description']) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    }
    if (url.hash) {
      const rawHash = url.hash.slice(1);
      if (rawHash.includes('=')) {
        const hashParams = new URLSearchParams(rawHash);
        let hashChanged = false;
        for (const key of ['error', 'error_code', 'error_description']) {
          if (hashParams.has(key)) {
            hashParams.delete(key);
            hashChanged = true;
          }
        }
        if (hashChanged) {
          const nextHash = hashParams.toString();
          url.hash = nextHash ? `#${nextHash}` : '';
          changed = true;
        }
      }
    }
    if (changed) {
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);

  useEffect(() => {
    if (user) {
      setStep('ok');
      setSheet(null);
    }
  }, [user]);

  const startGoogleSignIn = async () => {
    if (step === 'busy') {
      return;
    }
    if (isAndroidWebView() && !isNativeApp()) {
      // Inside the Android app, but its native bridge is missing, so Google cannot return to the app.
      window.alert('This app version cannot return from Google sign-in. Please install the latest app, or use phone and password.');
      return;
    }
    setStep('busy');
    try {
      const err = await signInWithGoogle();
      if (err) {
        setStep('fail');
      } else if (isNativeApp()) {
        // The sign-in page is open in a system browser tab. The app picks the person up again
        // through the return link, so do not leave the "Signing you in" sheet hanging here.
        setStep('idle');
      }
    } catch {
      setStep('fail');
    }
  };

  const openStaffSheet = () => {
    setStaffMode('signin');
    setSheet('staff');
  };

  const continueAfterSignIn = () => {
    onContinue?.();
  };

  if (step === 'fail') {
    return (
      <SignInFailScreen onTryAgain={() => setStep('idle')} onClose={onClose} />
    );
  }

  if (variant === 'modal') {
    return (
      <div
        data-variant={variant}
        className="relative mx-auto flex min-h-dvh w-full max-w-[560px] flex-col overflow-hidden bg-bg px-5 pt-6 pb-8 font-medium text-ink md:min-h-0 md:max-w-md md:rounded-[28px] md:border md:border-line md:bg-white md:p-7 md:shadow-2xl"
      >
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

        <h1 className="m-0 mt-8 text-[24px] leading-8 font-extrabold">Sign in to continue</h1>
        <p className="m-0 mt-1 mb-5 text-[13px] text-muted">
          Sign in to place your order and track it live.
        </p>

        {step === 'cancel' ? (
          <div
            role="status"
            className="mb-3 flex-none rounded-[14px] bg-warn-bg px-3.5 py-3 text-[13px] leading-[18px] font-bold text-warn-ink"
          >
            Sign-in cancelled. Please sign in to order.
          </div>
        ) : null}

        {showGoogle ? (
          <button
            type="button"
            onClick={() => void startGoogleSignIn()}
            disabled={step === 'busy'}
            className="flex h-[52px] w-full flex-none items-center justify-center rounded-2xl border-2 border-ink bg-ink text-[15px] font-extrabold text-white disabled:opacity-60"
          >
            Continue with Google
          </button>
        ) : null}
        <BuildTag />

        <div className="my-4 flex items-center gap-3 text-[12px] font-bold text-muted">
          <span className="h-px flex-1 bg-line" />
          or use phone or email
          <span className="h-px flex-1 bg-line" />
        </div>

        <CustomerAuthForm />

        {step === 'busy' ? <BusySheet /> : null}
        {step === 'ok' ? <SignedInSheet onContinue={continueAfterSignIn} /> : null}
        {sheet === 'staff' ? (
          <StaffSignInSheet initialMode={staffMode} onClose={() => setSheet(null)} />
        ) : null}
      </div>
    );
  }

  return (
    <div
      data-variant={variant}
      className="relative mx-auto flex min-h-dvh w-full max-w-[560px] flex-col overflow-hidden bg-bg font-medium text-ink md:grid md:min-h-[600px] md:max-w-5xl md:grid-cols-2 md:rounded-[32px] md:border md:border-line md:bg-white md:shadow-xl md:my-[max(1.5rem,calc(50dvh-300px))]"
    >
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in"
          className="absolute top-4 right-4 z-30 flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white md:bg-tint md:text-brand"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}

      <div className="flex h-[450px] flex-none flex-col justify-between rounded-b-[48px] bg-brand px-6 py-9 text-white md:h-auto md:justify-center md:gap-8 md:rounded-none md:rounded-l-[32px] md:p-12">
        <h1 className="m-0 text-[32px] leading-[1.35] font-extrabold md:text-4xl md:leading-[1.2]">
          Your town’s groceries,
          <br />
          at your door.
        </h1>
        <div className="flex justify-center">
          <SignInIllustration />
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-end gap-3 px-5 py-[18px] md:justify-center md:gap-4 md:p-12">
        {step === 'cancel' ? (
          <div
            role="status"
            className="flex-none rounded-[14px] bg-warn-bg px-3.5 py-3 text-[13px] leading-[18px] font-bold text-warn-ink"
          >
            Sign-in cancelled. Please sign in to order.
          </div>
        ) : null}

        <div className="flex justify-center gap-2 text-[12px] font-extrabold">
          <span className="rounded-full bg-white px-3 py-2">
            {formatPaiseToInr(platformConfig.deliveryFeePaise)} delivery
          </span>
          <span className="rounded-full bg-white px-3 py-2">Cash / UPI</span>
          <span className="rounded-full bg-white px-3 py-2">
            {formatServiceHoursRange(platformConfig.serviceStartIst, platformConfig.serviceEndIst)}
          </span>
        </div>

        {showGoogle ? (
          <button
            type="button"
            onClick={() => void startGoogleSignIn()}
            disabled={step === 'busy'}
            className="flex h-[52px] w-full flex-none items-center justify-center rounded-2xl border-2 border-ink bg-ink text-[15px] leading-[normal] font-extrabold text-white disabled:opacity-60"
          >
            Continue with Google
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => setSheet('customer')}
          disabled={step === 'busy'}
          className={
            showGoogle
              ? 'flex min-h-11 flex-none items-center justify-center text-[13.5px] font-extrabold text-brand disabled:opacity-60'
              : 'flex h-[52px] w-full flex-none items-center justify-center rounded-2xl border-2 border-ink bg-ink text-[15px] font-extrabold text-white disabled:opacity-60'
          }
        >
          Use phone or email instead
        </button>

        <span className="text-center text-[11.5px] text-muted">
          We use your name and email only for orders.
        </span>

        {onBrowse ? (
          <button
            type="button"
            onClick={onBrowse}
            className="flex min-h-11 flex-none items-center justify-center text-[14px] font-extrabold text-brand"
          >
            Just browse
          </button>
        ) : null}

        {showStaffLink ? (
          <button
            type="button"
            onClick={openStaffSheet}
            className="flex min-h-11 flex-none items-center justify-center text-[12.5px] font-extrabold text-muted"
          >
            Staff or admin? Sign in here
          </button>
        ) : null}
      </div>

      {step === 'busy' ? <BusySheet /> : null}

      {step === 'ok' ? <SignedInSheet onContinue={continueAfterSignIn} /> : null}

      {sheet === 'customer' ? (
        <CustomerSignInSheet onClose={() => setSheet(null)} />
      ) : null}

      {sheet === 'staff' ? (
        <StaffSignInSheet
          initialMode={staffMode}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </div>
  );
}

function SignInIllustration() {
  return (
    <svg
      width="340"
      height="190"
      viewBox="0 0 340 190"
      aria-hidden="true"
      className="h-[190px] w-[340px] max-w-full shrink-0"
    >
      <ellipse cx="170" cy="182" rx="136" ry="6" fill="#14261D" opacity=".13" />
      <svg x="10" y="102" width="87" height="87" viewBox="0 0 64 64">
        <path
          d="M27 6h10v10l7 9v29q0 4-4 4H24q-4 0-4-4V25l7-9z"
          fill="#F6C343"
        />
        <rect x="27" y="4" width="10" height="7" fill="#C53030" />
        <rect x="20" y="32" width="24" height="16" fill="#FFF3C4" />
        <circle cx="32" cy="40" r="5" fill="#DD6B20" />
      </svg>
      <svg x="243" y="102" width="87" height="87" viewBox="0 0 64 64">
        <path
          d="M20 20l6-10h12l6 10v34a4 4 0 0 1-4 4H24a4 4 0 0 1-4-4z"
          fill="#fff"
          stroke="#2B6CB0"
          strokeWidth="2"
        />
        <path d="M26 10h12v7H26z" fill="#2B6CB0" />
        <rect x="20" y="31" width="24" height="15" fill="#63B3ED" />
      </svg>
      <svg x="68" y="102" width="87" height="87" viewBox="0 0 64 64">
        <path
          d="M18 16h28l6 36q1 6-6 6H18q-7 0-6-6z"
          fill="#D9A25F"
        />
        <path d="M22 8h20l-3 8H25z" fill="#B7793A" />
        <ellipse cx="32" cy="38" rx="12" ry="10" fill="#FFF7E6" />
        <path
          d="M27 36l3 3M34 34l3 4M31 42l4 1"
          stroke="#B7793A"
          strokeWidth="2"
        />
      </svg>
      <svg x="185" y="102" width="87" height="87" viewBox="0 0 64 64">
        <circle cx="32" cy="36" r="21" fill="#E53E3E" />
        <circle cx="24" cy="30" r="5" fill="#FC8181" />
        <path
          d="M32 17l-10-5 7 9-9 3 12 1 12-1-9-3 7-9z"
          fill="#2F855A"
        />
      </svg>
      <svg x="117" y="84" width="106" height="106" viewBox="0 0 64 64">
        <path
          d="M32 56C8 46 8 20 32 8c24 12 24 38 0 48z"
          fill="#38A169"
        />
        <path
          d="M32 14v46M32 30l-10-8M32 40l11-9"
          stroke="#C6F6D5"
          strokeWidth="2.5"
          fill="none"
        />
      </svg>
    </svg>
  );
}

function SheetShell({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="absolute inset-0 z-20 flex flex-col justify-end bg-[rgba(10,25,17,0.55)] md:fixed md:items-center md:justify-center md:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="flex flex-col gap-3 rounded-t-[28px] bg-white px-4 py-5 md:w-full md:max-w-md md:rounded-[28px] md:p-6 md:shadow-2xl"
      >
        {children}
      </div>
    </div>
  );
}

/** Tiny line that shows which build is running and whether it is inside the Android app. */
function BuildTag() {
  const mode = isNativeApp() ? 'app' : isAndroidWebView() ? 'app, no bridge' : 'web';
  return (
    <span className="mt-1 block text-center text-[10px] text-muted">
      {`Build ${typeof __BUILD_ID__ === 'string' ? __BUILD_ID__.slice(-6) : 'dev'} - ${mode}${isAndroidWebView() ? ` (${nativeBridgeSummary()})` : ''}`}
    </span>
  );
}

function BusySheet() {
  return (
    <SheetShell label="Signing you in">
      <div className="flex flex-col items-center gap-3 p-5">
        <Spinner size="lg" />
        <b className="text-base font-bold">Signing you in…</b>
      </div>
    </SheetShell>
  );
}

function SignedInSheet({ onContinue }: { readonly onContinue: () => void }) {
  return (
    <SheetShell label="Signed in">
      <div className="flex flex-col items-center gap-2.5">
        <span
          aria-hidden="true"
          className="flex h-[104px] w-[104px] items-center justify-center rounded-full bg-brand text-[48px] font-extrabold text-white"
        >
          ✓
        </span>
        <b className="text-[18px] leading-[normal] font-bold">Signed in</b>
      </div>
      <button
        type="button"
        onClick={onContinue}
        className="flex h-[52px] w-full flex-none items-center justify-center rounded-2xl border-2 border-brand bg-brand text-[15px] font-extrabold text-white"
      >
        Continue
      </button>
    </SheetShell>
  );
}
