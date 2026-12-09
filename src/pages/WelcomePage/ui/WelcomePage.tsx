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
    <div className="flex min-h-dvh flex-col items-center justify-center bg-gradient-to-b from-[#f3fbf6] via-white to-[#edf8f1] px-4 py-6">
      <div className="flex w-full max-w-md flex-col items-center justify-between text-center">
        {/* Top Express Pill + Logo + Title */}
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e2f5e7] px-3.5 py-1.5 text-[11px] font-extrabold tracking-wide text-[#175933]">
          <Clock className="h-3.5 w-3.5 text-[#139c4f]" aria-hidden="true" />
          15 MINS EXPRESS DELIVERY
        </span>

        <div className="mt-5">
          <OoruLoLogo variant="dark" />
        </div>

        <h1 className="mt-5 text-[27px] font-extrabold leading-[1.16] tracking-tight text-[#144d29]">
          Your Ooru&apos;s Superfast
          <br />
          Grocery Store
        </h1>

        <p className="mt-2.5 max-w-xs text-xs leading-relaxed text-slate-600 sm:text-sm">
          Fresh vegetables, dairy, staples &amp; daily essentials delivered to your doorstep in 15
          minutes.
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
          <div className="rounded-2xl border border-slate-200/80 bg-white px-2 py-3 shadow-2xs">
            <Leaf className="mx-auto h-5 w-5 text-[#144d29]" aria-hidden="true" />
            <p className="mt-1.5 text-[11px] font-extrabold text-[#181725]">100% Farm Fresh</p>
            <p className="mt-0.5 text-[9px] leading-tight text-slate-500">
              • Direct from local ooru farms
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white px-2 py-3 shadow-2xs">
            <span className="mx-auto flex h-5 w-5 items-center justify-center rounded-full border border-[#144d29] text-[#144d29]">
              <IndianRupee className="h-3 w-3" aria-hidden="true" />
            </span>
            <p className="mt-1.5 text-[11px] font-extrabold text-[#181725]">Best Kirana Prices</p>
            <p className="mt-0.5 text-[9px] leading-tight text-slate-500">
              • Up to 50% OFF daily
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white px-2 py-3 shadow-2xs">
            <ShieldCheck className="mx-auto h-5 w-5 text-[#144d29]" aria-hidden="true" />
            <p className="mt-1.5 text-[11px] font-extrabold text-[#181725]">No Hidden Fees</p>
            <p className="mt-0.5 text-[9px] leading-tight text-slate-500">
              • Zero surge on daily staples
            </p>
          </div>
        </div>

        {/* Indicator Dots */}
        <div className="my-4 flex justify-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#144d29]" />
          <span className="h-2 w-2 rounded-full bg-slate-300" />
          <span className="h-2 w-2 rounded-full bg-slate-300" />
        </div>

        {/* Primary CTA */}
        <button
          type="button"
          onClick={() => (user ? handleBrowseGuest() : navigate('/login'))}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#144d29] py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#0f3b1f] active:scale-[0.99]"
        >
          {user ? 'Start Shopping in OoruLo' : 'Get Started with Mobile'}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="mt-3.5 flex flex-col items-center gap-1.5 text-xs text-slate-600">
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
