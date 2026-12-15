import { ArrowRight, Clock, IndianRupee, Leaf, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { GROCERY_HERO_IMAGES } from '@/shared/lib/productImages';
import { OoruLoLogo } from '@/shared/ui/OoruLoBrand';

export const WELCOME_SEEN_KEY = 'oorulo_welcome_entered_v1';

/**
 * Default landing experience for OoruLo matching Template 1:
 * Express delivery badge, OoruLo brand mark, superfast headline,
 * seamless white-background produce basket, 3 trust cards, and mobile CTA.
 */
export function WelcomePage() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const handleBrowseGuest = () => {
    try {
      sessionStorage.setItem(WELCOME_SEEN_KEY, '1');
    } catch {
      // ignore storage errors
    }
    navigate('/home');
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-bg px-4 py-6">
      <div className="flex w-full max-w-md flex-col items-center justify-between text-center">
        {/* Top Express Pill + Logo + Title */}
        <span className="inline-flex items-center gap-1.5 rounded-full bg-tint px-3.5 py-1.5 text-[11px] font-extrabold tracking-wide text-brand">
          <Clock className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
          15 MINS EXPRESS DELIVERY
        </span>

        <div className="mt-5">
          <OoruLoLogo variant="dark" />
        </div>

        <h1 className="mt-5 text-[27px] font-extrabold leading-[1.16] tracking-tight text-ink">
          Your Town&apos;s Superfast
          <br />
          Grocery &amp; Food Store
        </h1>

        <p className="mt-2.5 max-w-xs text-xs leading-relaxed text-muted sm:text-sm">
          Fresh vegetables, dairy, staples &amp; local restaurant food delivered to your doorstep.
        </p>

        {/* Seamless White-Background Produce Basket Cutout */}
        <div className="my-4 w-full max-w-[290px]">
          <img
            src={GROCERY_HERO_IMAGES.welcomeBasket}
            alt="Fresh vegetables, milk, curd, bananas, apples and rice basket"
            className="mx-auto h-52 w-full object-contain mix-blend-multiply sm:h-56"
          />
        </div>

        {/* 3 Value Pillars */}
        <div className="grid w-full grid-cols-3 gap-2 text-center">
          <div className="rounded-[20px] border border-line bg-white px-2 py-3 shadow-xs">
            <Leaf className="mx-auto h-5 w-5 text-brand" aria-hidden="true" />
            <p className="mt-1.5 text-[11px] font-extrabold text-ink">100% Farm Fresh</p>
            <p className="mt-0.5 text-[9px] leading-tight text-muted">
              Direct from local farms
            </p>
          </div>

          <div className="rounded-[20px] border border-line bg-white px-2 py-3 shadow-xs">
            <span className="mx-auto flex h-5 w-5 items-center justify-center rounded-full border border-brand text-brand">
              <IndianRupee className="h-3 w-3" aria-hidden="true" />
            </span>
            <p className="mt-1.5 text-[11px] font-extrabold text-ink">Best Local Prices</p>
            <p className="mt-0.5 text-[9px] leading-tight text-muted">
              Daily savings on staples
            </p>
          </div>

          <div className="rounded-[20px] border border-line bg-white px-2 py-3 shadow-xs">
            <ShieldCheck className="mx-auto h-5 w-5 text-brand" aria-hidden="true" />
            <p className="mt-1.5 text-[11px] font-extrabold text-ink">Flat Rs 20 Delivery</p>
            <p className="mt-0.5 text-[9px] leading-tight text-muted">
              One fee for mixed carts
            </p>
          </div>
        </div>

        {/* Indicator Dots */}
        <div className="my-4 flex justify-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-brand" />
          <span className="h-2 w-2 rounded-full bg-line" />
          <span className="h-2 w-2 rounded-full bg-line" />
        </div>

        {/* Primary CTA */}
        <button
          type="button"
          onClick={() => (user ? handleBrowseGuest() : navigate('/login'))}
          className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-brand text-sm font-bold text-white shadow-sm transition hover:opacity-95 active:scale-[0.99]"
        >
          {user ? 'Start Shopping in Mana Oori' : 'Continue to Sign In'}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="mt-3.5 flex flex-col items-center gap-1.5 text-xs text-muted">
          {!user ? (
            <p>
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => navigate('/login?tab=email')}
                className="font-bold text-[#144d29] underline underline-offset-2"
              >
                Sign In
              </button>
            </p>
          ) : null}

          <button
            type="button"
            onClick={handleBrowseGuest}
            className="text-[11px] font-semibold text-slate-500 hover:text-[#144d29]"
          >
            Browse OoruLo store &rarr;
          </button>
        </div>
      </div>
    </div>
  );
}
