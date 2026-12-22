import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { Spinner } from '@/shared/ui/Spinner';

export const WELCOME_SEEN_KEY = 'oorulo_welcome_entered_v1';

function markWelcomeSeen() {
  try {
    sessionStorage.setItem(WELCOME_SEEN_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

/**
 * R_Splash — Mana Oori splash screen.
 * Brand-first, then hands over to sign-in (or the store for signed-in users).
 */
export function WelcomePage() {
  const navigate = useNavigate();
  const { user, isLoading } = useAuth();
  // Guests go straight to the store. Sign in is asked only when they order.
  const destination = user ? '/home' : '/location';

  useEffect(() => {
    if (isLoading) {
      return;
    }
    const timer = window.setTimeout(() => {
      markWelcomeSeen();
      navigate(destination, { replace: true });
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [isLoading, user, navigate, destination]);

  return (
    <Link
      to={destination}
      onClick={markWelcomeSeen}
      aria-label="Open Mana Oori"
      className="flex min-h-dvh w-full flex-col items-center justify-center gap-4 bg-brand text-white"
    >
      <svg
        width="120"
        height="132"
        viewBox="0 0 132 150"
        aria-hidden="true"
        className="h-[132px] w-[120px] shrink-0 md:h-[164px] md:w-[150px]"
      >
        <path
          d="M66 4C31 4 8 30 8 62c0 38 44 68 58 84 14-16 58-46 58-84C124 30 101 4 66 4z"
          fill="#F5C451"
        />
        <path d="M36 68l30-27 30 27v30H36z" fill="#006D6F" />
        <path d="M58 98V78h16v20" fill="#F5C451" />
      </svg>
      <span className="text-[38px] leading-[normal] font-bold md:text-5xl">Mana Oori</span>
      <span className="text-[14px] leading-[normal] font-medium md:text-base">
        Grocery and food, delivered home
      </span>
      <Spinner />
    </Link>
  );
}
