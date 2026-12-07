import {
  ArrowRight,
  Compass,
  Loader2,
  LocateFixed,
  MapPin,
  MapPinPlus,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Town } from '@/entities/town';
import { useTownContext } from '@/features/town-discovery';
import { formatMetersToKm, formatPaiseToInr } from '@/shared/lib/format';

export function HomePage() {
  const navigate = useNavigate();
  const {
    launchedTowns,
    isLoadingTowns,
    townsError,
    activeTown,
    geoStatus,
    geoErrorMessage,
    supabaseConfigured,
    resolveFromGps,
    selectTown,
    setWaitlistOpen,
    refetchTowns,
  } = useTownContext();

  const attemptedAutoGeo = useRef(false);

  useEffect(() => {
    if (attemptedAutoGeo.current || activeTown !== null || !supabaseConfigured) {
      return;
    }
    attemptedAutoGeo.current = true;
    void resolveFromGps().then((resolved) => {
      if (resolved?.matched && resolved.town) {
        navigate(`/t/${resolved.town.slug}`, { replace: true });
      }
    });
  }, [activeTown, navigate, resolveFromGps, supabaseConfigured]);

  const handleManualGps = async () => {
    const resolved = await resolveFromGps();
    if (resolved?.matched && resolved.town) {
      navigate(`/t/${resolved.town.slug}`);
    }
  };

  const handleOpenTown = (town: Town) => {
    selectTown(town);
    navigate(`/t/${town.slug}`);
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Hero Section */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
          <Sparkles className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
          Hyperlocal Products &amp; Services
        </div>

        <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Your town&apos;s trusted shops &amp; technicians, in one fast app.
        </h1>

        <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
          Order groceries, pharmacy essentials, or book verified local services directly from
          neighbourhood businesses within 10 km.
        </p>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => void handleManualGps()}
            disabled={geoStatus === 'locating'}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3.5 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-60"
          >
            {geoStatus === 'locating' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <LocateFixed className="h-4 w-4" aria-hidden="true" />
            )}
            {geoStatus === 'locating' ? 'Detecting Your Town...' : 'Detect My Nearest Town'}
          </button>

          <button
            type="button"
            onClick={() => setWaitlistOpen(true)}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3.5 text-sm font-semibold text-slate-900 transition hover:bg-slate-50 active:scale-[0.99]"
          >
            <MapPinPlus className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            Request Your Town
          </button>
        </div>

        {/* Geo Resolution Status Feedback */}
        {geoStatus === 'unmatched' ? (
          <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-slate-900">
            <p className="font-semibold">We haven&apos;t launched in your immediate area yet.</p>
            <p className="mt-1 text-xs text-slate-700">
              Browse any active town below or submit your town to our priority launch waitlist.
            </p>
            <button
              type="button"
              onClick={() => setWaitlistOpen(true)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Join Launch Waitlist
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {(geoStatus === 'denied' || geoStatus === 'error') && geoErrorMessage ? (
          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs font-medium text-slate-700">
            {geoErrorMessage}
          </div>
        ) : null}

        {activeTown ? (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
            <div className="flex items-center gap-2.5">
              <MapPin className="h-5 w-5 text-emerald-600" aria-hidden="true" />
              <div>
                <p className="text-xs font-medium text-emerald-800">Selected Town</p>
                <p className="text-sm font-bold text-slate-900">
                  {activeTown.name}, {activeTown.state}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate(`/t/${activeTown.slug}`)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Open {activeTown.name}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </section>

      {/* Launched Towns Directory */}
      <section aria-labelledby="launched-towns-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="launched-towns-heading" className="text-base font-bold text-slate-900">
            Active Towns
          </h2>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
            <Compass className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            {launchedTowns.length} live
          </span>
        </div>

        {!supabaseConfigured ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-700">
            <p className="font-semibold text-slate-900">Connect Supabase to load live towns</p>
            <p className="mt-1 text-xs text-slate-600">
              Copy <code className="rounded bg-slate-100 px-1.5 py-0.5">.env.example</code> to{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5">.env</code> with your Supabase
              URL and anon key, then apply migrations{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5">001_foundation_and_towns.sql</code>{' '}
              and <code className="rounded bg-slate-100 px-1.5 py-0.5">002_seed_towns.sql</code>.
            </p>
          </div>
        ) : isLoadingTowns ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {[1, 2].map((item) => (
              <div
                key={item}
                className="h-36 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
              />
            ))}
          </div>
        ) : townsError ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
            <p className="font-semibold">Unable to load launched towns</p>
            <p className="mt-1 text-xs">{townsError}</p>
            <button
              type="button"
              onClick={() => void refetchTowns()}
              className="mt-3 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white"
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {launchedTowns.map((town) => (
              <button
                key={town.id}
                type="button"
                onClick={() => handleOpenTown(town)}
                className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-xs transition hover:border-emerald-500 hover:shadow-md active:scale-[0.99]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900 group-hover:text-emerald-700">
                        {town.name}
                      </h3>
                      <p className="text-xs font-medium text-slate-500">{town.state}</p>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      Live
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {town.enabled_categories.slice(0, 4).map((category) => (
                      <span
                        key={category}
                        className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                      >
                        {category}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
                  <span>
                    {formatMetersToKm(town.default_search_radius_meters)} radius •{' '}
                    {town.default_delivery_fee_paise === 0
                      ? 'Free delivery'
                      : `${formatPaiseToInr(town.default_delivery_fee_paise)} delivery`}
                  </span>
                  <ArrowRight
                    className="h-4 w-4 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-emerald-600"
                    aria-hidden="true"
                  />
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
