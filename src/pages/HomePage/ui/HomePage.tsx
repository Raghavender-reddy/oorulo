import { AlertCircle, MapPinPlus, RefreshCw } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useAuth } from '@/features/auth';
import { useTownContext } from '@/features/town-discovery';
import { TownHomePage } from '@/pages/TownHomePage';
import { WelcomePage } from '@/pages/WelcomePage';
import { PageLoader } from '@/shared/ui/Spinner';

export interface HomePageProps {
  readonly forceStoreHome?: boolean;
}

/**
 * Default landing route (`/`).
 * Shows the Mana Oori Welcome screen by default until the visitor logs in or chooses
 * "Get Started" / "Browse Mana Oori store", then loads their resolved town store home.
 */
export function HomePage({ forceStoreHome = false }: HomePageProps = {}) {
  const { profile, isLoading: isAuthLoading } = useAuth();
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

  if (!forceStoreHome) {
    return <WelcomePage />;
  }

  if (isAuthLoading || (isLoadingTowns && !resolvedTown)) {
    return (
      <div className="rounded-2xl border border-line bg-white">
        <PageLoader label="Loading your town…" />
      </div>
    );
  }

  if (resolvedTown) {
    return <TownHomePage townOverride={resolvedTown} />;
  }

  return (
    <div className="rounded-2xl border border-line bg-white p-6 text-center">
      <AlertCircle className="mx-auto h-10 w-10 text-brand" aria-hidden="true" />
      <h1 className="mt-3 text-lg font-extrabold text-ink">No launched towns available yet</h1>
      <p className="mt-1 text-xs text-muted">
        {townsError ?? 'Join the launch waitlist or retry loading active towns.'}
      </p>
      <div className="mt-5 flex justify-center gap-2.5">
        <button
          type="button"
          onClick={() => void refetchTowns()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-4 py-2 text-xs font-extrabold text-white"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Retry
        </button>
        <button
          type="button"
          onClick={() => setWaitlistOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-line px-4 py-2 text-xs font-extrabold text-ink"
        >
          <MapPinPlus className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
          Request Town
        </button>
      </div>
    </div>
  );
}
