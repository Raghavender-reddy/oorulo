import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth';

export const WELCOME_SEEN_KEY = 'oorulo_welcome_entered_v1';

/**
 * Splash screen (template 1). Brand-first, then hands over to sign-in.
 * Guests can skip straight to the store; the choice is remembered for the session.
 */
export function WelcomePage() {
  const navigate = useNavigate();
  const { user, isLoading } = useAuth();

  const enterStore = () => {
    try {
      sessionStorage.setItem(WELCOME_SEEN_KEY, '1');
    } catch {
      // ignore storage errors
    }
    navigate(user ? '/home' : '/login', { replace: true });
  };

  useEffect(() => {
    if (isLoading) {
      return;
    }
    const timer = window.setTimeout(() => {
      try {
        sessionStorage.setItem(WELCOME_SEEN_KEY, '1');
      } catch {
        // ignore storage errors
      }
      navigate(user ? '/home' : '/login', { replace: true });
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [isLoading, user, navigate]);

  return (
    <button
      type="button"
      onClick={enterStore}
      className="flex min-h-dvh w-full flex-col items-center justify-center bg-brand px-6 text-center text-white"
      aria-label="Continue to Mana Oori"
    >
      <span className="flex h-20 w-20 items-center justify-center rounded-[26px] bg-white/12 text-3xl font-extrabold text-gold">
        MO
      </span>
      <h1 className="mt-6 text-[32px] leading-9 font-extrabold tracking-tight">Mana Oori</h1>
      <p className="mt-2 text-sm text-white/75">Grocery and food, delivered home</p>

      <span className="mt-10 inline-flex items-center gap-2 rounded-full bg-gold px-5 py-2.5 text-[12px] font-extrabold text-ink">
        Tap to continue
      </span>

      <div className="mt-10 flex flex-wrap justify-center gap-2 text-[10px] font-extrabold text-white/70">
        <span className="rounded-full border border-white/20 px-3 py-1.5">Within 5 km</span>
        <span className="rounded-full border border-white/20 px-3 py-1.5">Cash / UPI</span>
        <span className="rounded-full border border-white/20 px-3 py-1.5">7am–7pm</span>
      </div>
    </button>
  );
}
