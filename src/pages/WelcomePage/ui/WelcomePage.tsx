import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth';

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
      className="relative flex min-h-dvh w-full flex-col items-center justify-center overflow-hidden bg-[#F9F6FF] text-[#43087F]"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 400 800"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        <path d="M0 0H400V150C380 190 330 175 300 120C270 70 215 55 185 25C165 5 150 0 130 0Z" fill="#E7DAFA" />
        <path d="M130 0H400V165C350 160 315 110 280 70C245 30 190 38 150 15C140 8 135 4 130 0Z" fill="#D9C6F7" opacity="0.8" />
        <path d="M0 0H190C150 60 60 110 0 70Z" fill="#EFE6FD" />
        <path d="M0 700C70 650 150 690 200 740C230 770 250 800 250 800H0Z" fill="#E4D6F8" />
        <path d="M0 740C60 700 140 730 190 770L210 800H0Z" fill="#D5C2F3" opacity="0.7" />
        <path d="M400 690C340 660 270 700 230 750C215 770 205 790 200 800H400Z" fill="#FDE9E0" />
      </svg>

      <div className="relative z-10 flex flex-col items-center px-6 text-center">
        <span className="splash-word text-[64px] leading-none font-extrabold tracking-[-0.03em] whitespace-nowrap md:text-[84px]">
          Oorulo
        </span>
        <svg
          aria-hidden="true"
          viewBox="0 0 220 40"
          className="mt-2 h-7 w-[170px] overflow-visible md:h-9 md:w-[220px]"
        >
          <path
            d="M12 8C60 44 160 44 208 6"
            fill="none"
            stroke="#E8325F"
            strokeWidth="11"
            strokeLinecap="round"
            pathLength={100}
            className="splash-smile"
          />
        </svg>
        <span className="splash-tagline mt-7 text-[15px] leading-tight font-medium tracking-wide md:text-lg">
          Fresh Groceries. Tasty Food.
        </span>
      </div>

      <div
        role="img"
        aria-label="Loading"
        className="absolute bottom-16 z-10 flex items-center gap-3 md:bottom-20"
      >
        {['#43087F', '#B79AE8', '#FF6B8B'].map((color, i) => (
          <span
            key={color}
            className="splash-dot h-3 w-3 rounded-full"
            style={{ backgroundColor: color, animationDelay: `${i * 0.18}s` }}
          />
        ))}
      </div>
    </Link>
  );
}
