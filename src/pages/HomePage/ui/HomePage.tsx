import { AlertCircle, MapPinPlus, RefreshCw } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useAuth } from '@/features/auth';
import { useTownContext } from '@/features/town-discovery';
import { TownHomePage } from '@/pages/TownHomePage';
import { WELCOME_SEEN_KEY, WelcomePage } from '@/pages/WelcomePage';

export interface HomePageProps {
  readonly forceStoreHome?: boolean;
}

/**
 * Default landing route (`/`).
 * Shows the OoruLo Welcome screen by default until the visitor logs in or chooses
 * "Get Started" / "Browse OoruLo store", then loads their resolved town store home.
 */
export function HomePage({ forceStoreHome = false }: HomePageProps = {}) {
  const { user, profile, isLoading: isAuthLoading } = useAuth();
  const {
    launchedTowns,
    isLoadingTowns,
    townsError,
    activeTown,
    supabaseConfigured,
    resolveFromGps,
    selectTown,
    setWaitlistOpen,
    refetchTowns,
  } = useTownContext();

  const attemptedAutoGeo = useRef(false);

  let welcomeAlreadyEntered = false;
  try {
    welcomeAlreadyEntered = sessionStorage.getItem(WELCOME_SEEN_KEY) === '1';
  } catch {
    welcomeAlreadyEntered = false;
  }

  const preferredTown = profile?.preferred_town_id
    ? launchedTowns.find((t) => t.id === profile.preferred_town_id) ?? null
    : null;

  const resolvedTown = preferredTown ?? activeTown ?? launchedTowns[0] ?? null;

  useEffect(() => {
    if (preferredTown && activeTown?.id !== preferredTown.id) {
      selectTown(preferredTown);
    }
  }, [preferredTown, activeTown?.id, selectTown]);

  useEffect(() => {
    if (
      attemptedAutoGeo.current ||
      !supabaseConfigured ||
      isAuthLoading ||
      preferredTown !== null ||
      activeTown !== null
    ) {
      return;
    }
    attemptedAutoGeo.current = true;
    void resolveFromGps();
  }, [supabaseConfigured, isAuthLoading, preferredTown, activeTown, resolveFromGps]);

  if (!forceStoreHome && !isAuthLoading && !user && !welcomeAlreadyEntered) {
    return <WelcomePage />;
  }

  if (isLoadingTowns && !resolvedTown) {
    return (
      <div className="space-y-4">
        <div className="h-14 animate-pulse rounded-2xl bg-slate-200" />
        <div className="h-36 animate-pulse rounded-2xl bg-emerald-600/20" />
        <div className="grid grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-24 animate-pulse rounded-2xl bg-slate-200" />
          ))}
        </div>
      </div>
    );
  }

  if (resolvedTown) {
    return <TownHomePage townOverride={resolvedTown} />;
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs">
      <AlertCircle className="mx-auto h-10 w-10 text-emerald-600" aria-hidden="true" />
      <h1 className="mt-3 text-lg font-bold text-slate-900">No launched towns available yet</h1>
      <p className="mt-1 text-xs text-slate-600">
        {townsError ?? 'Join the launch waitlist or retry loading active towns.'}
      </p>
      <div className="mt-5 flex justify-center gap-2.5">
        <button
          type="button"
          onClick={() => void refetchTowns()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Retry
        </button>
        <button
          type="button"
          onClick={() => setWaitlistOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
        >
          <MapPinPlus className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
          Request Town
        </button>
      </div>
    </div>
  );
}
