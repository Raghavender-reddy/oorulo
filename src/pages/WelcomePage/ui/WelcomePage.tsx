import { ArrowRight, Clock, IndianRupee, Leaf, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { GROCERY_HERO_IMAGES } from '@/shared/lib/productImages';
import { OoruLoLogo } from '@/shared/ui/OoruLoBrand';

/**
 * Full-screen OoruLo welcome & brand onboarding experience matching
 * the uploaded OoruLo Welcome screen design.
 */
export function WelcomePage() {
  const navigate = useNavigate();
  const { user, openAuthModal } = useAuth();

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-7rem)] max-w-md flex-col items-center justify-between rounded-3xl bg-gradient-to-b from-[#f3faf5] via-white to-[#eef8f1] px-5 py-6 text-center shadow-sm">
      {/* Express Delivery Pill + OoruLo Logo */}
      <div className="flex flex-col items-center">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#dff3e4] px-3.5 py-1.5 text-[11px] font-extrabold tracking-wide text-[#175933]">
          <Clock className="h-3.5 w-3.5 text-[#139c4f]" aria-hidden="true" />
          15 MINS EXPRESS DELIVERY
        </span>

        <div className="mt-5">
          <OoruLoLogo variant="dark" />
        </div>

        <h1 className="mt-5 text-[26px] font-extrabold leading-[1.18] tracking-tight text-[#144d29]">
          Your Ooru&apos;s Superfast Grocery Store
        </h1>

        <p className="mt-2.5 max-w-xs text-xs leading-relaxed text-slate-600">
          Fresh vegetables, dairy, staples &amp; daily essentials delivered to your doorstep in 15
          minutes.
        </p>
      </div>

      {/* Fresh Produce Basket Centerpiece */}
      <div className="my-5 w-full max-w-[270px] overflow-hidden rounded-3xl border border-emerald-100 bg-white p-2 shadow-md">
        <img
          src={GROCERY_HERO_IMAGES.promoVeg}
          alt="Fresh vegetables, milk, curd and staples basket"
          className="h-44 w-full rounded-2xl object-cover"
        />
      </div>

      {/* 3 Trust Cards + Dots + Deep Green CTA */}
      <div className="w-full space-y-5">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl border border-emerald-100 bg-white p-2.5 shadow-2xs">
            <Leaf className="mx-auto h-5 w-5 text-[#175933]" aria-hidden="true" />
            <p className="mt-1.5 text-[11px] font-extrabold text-[#181725]">100% Farm Fresh</p>
            <p className="mt-0.5 text-[9px] leading-tight text-slate-500">
              • Direct from local ooru farms
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-100 bg-white p-2.5 shadow-2xs">
            <span className="mx-auto flex h-5 w-5 items-center justify-center rounded-full border border-[#175933] text-[#175933]">
              <IndianRupee className="h-3 w-3" aria-hidden="true" />
            </span>
            <p className="mt-1.5 text-[11px] font-extrabold text-[#181725]">Best Kirana Prices</p>
            <p className="mt-0.5 text-[9px] leading-tight text-slate-500">
              • Up to 50% OFF daily
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-100 bg-white p-2.5 shadow-2xs">
            <ShieldCheck className="mx-auto h-5 w-5 text-[#175933]" aria-hidden="true" />
            <p className="mt-1.5 text-[11px] font-extrabold text-[#181725]">No Hidden Fees</p>
            <p className="mt-0.5 text-[9px] leading-tight text-slate-500">
              • Zero surge on daily staples
            </p>
          </div>
        </div>

        {/* Indicator Dots */}
        <div className="flex justify-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#144d29]" />
          <span className="h-2 w-2 rounded-full bg-slate-300" />
          <span className="h-2 w-2 rounded-full bg-slate-300" />
        </div>

        <button
          type="button"
          onClick={() => navigate('/')}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#144d29] py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#0f3b1f]"
        >
          Get Started with OoruLo
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>

        {!user ? (
          <p className="text-xs text-slate-600">
            Already have an account?{' '}
            <button
              type="button"
              onClick={() => openAuthModal('signin')}
              className="font-bold text-[#144d29] underline underline-offset-2"
            >
              Sign In
            </button>
          </p>
        ) : null}
      </div>
    </div>
  );
}
