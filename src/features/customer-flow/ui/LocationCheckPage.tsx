import { Check, Loader2, MapPin, MapPinOff, Navigation, Settings } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTownContext } from '@/features/town-discovery';
import { PrimaryButton, SecondaryButton } from './kit';

type Phase = 'intro' | 'locating' | 'inside' | 'outside' | 'denied' | 'gps_off';

/**
 * Location check (templates 03–04 and permission variants).
 * Verifies the device fix against the town hub radius before shopping.
 */
export function LocationCheckPage() {
  const navigate = useNavigate();
  const {
    resolveFromGps,
    geoStatus,
    geoErrorMessage,
    activeTown,
    launchedTowns,
    setWaitlistOpen,
    supabaseConfigured,
  } = useTownContext();
  const [phase, setPhase] = useState<Phase>('intro');

  const town = activeTown ?? launchedTowns[0] ?? null;

  useEffect(() => {
    if (phase !== 'locating') {
      return;
    }
    if (geoStatus === 'denied') {
      setPhase('denied');
    } else if (geoStatus === 'error') {
      setPhase('gps_off');
    }
  }, [geoStatus, phase]);

  const checkLocation = async () => {
    setPhase('locating');
    if (!supabaseConfigured) {
      setPhase(town ? 'inside' : 'outside');
      return;
    }
    const result = await resolveFromGps();
    if (result?.matched) {
      setPhase('inside');
    } else if (result) {
      setPhase('outside');
    }
  };

  const startShopping = () => {
    const slug = (activeTown ?? launchedTowns[0])?.slug;
    navigate(slug ? `/t/${slug}` : '/home', { replace: true });
  };

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-bg">
      <div className="rounded-b-[26px] bg-brand px-5 pt-6 pb-8 text-white">
        <p className="text-[11px] font-extrabold tracking-wide text-white/60 uppercase">
          03 · Location check
        </p>
        <div className="mt-6 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/12">
            <MapPin className="h-5 w-5 text-gold" aria-hidden="true" />
          </span>
          <div>
            <p className="text-[18px] font-extrabold">Mana Oori</p>
            <p className="text-[11px] text-white/70">
              {town ? `${town.name} hub · 5 km delivery` : 'Find your delivery hub'}
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between px-5 py-6">
        {phase === 'intro' ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-line bg-white p-5">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-tint text-brand">
                <Navigation className="h-5 w-5" aria-hidden="true" />
              </span>
              <h1 className="mt-4 text-xl font-extrabold text-ink">Allow location?</h1>
              <p className="mt-1.5 text-sm leading-6 text-muted">
                We check if we deliver to you (within 5 km of our hub). We never track you
                after the check.
              </p>
            </div>
            <div className="space-y-2">
              <PrimaryButton onClick={() => void checkLocation()}>
                Allow while using app
              </PrimaryButton>
              <SecondaryButton onClick={() => setPhase('denied')}>Don&apos;t allow</SecondaryButton>
            </div>
          </div>
        ) : null}

        {phase === 'locating' ? (
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-tint text-brand">
              <Loader2 className="h-7 w-7 animate-spin" aria-hidden="true" />
            </span>
            <h1 className="mt-4 text-xl font-extrabold text-ink">Finding your location…</h1>
            <p className="mt-1.5 max-w-xs text-sm text-muted">
              This takes a few seconds. Keep the app open.
            </p>
          </div>
        ) : null}

        {phase === 'inside' ? (
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-cta text-white">
              <Check className="h-8 w-8" aria-hidden="true" />
            </span>
            <h1 className="mt-4 text-xl font-extrabold text-ink">You are in our delivery area</h1>
            <p className="mt-1.5 max-w-xs text-sm text-muted">
              Checked with GPS. We deliver within 5 km of our {town?.name ?? 'town'} hub.
            </p>
            <div className="mt-6 w-full">
              <PrimaryButton onClick={startShopping}>Start shopping</PrimaryButton>
            </div>
          </div>
        ) : null}

        {phase === 'outside' ? (
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-warn-bg text-warn-ink">
              <MapPinOff className="h-8 w-8" aria-hidden="true" />
            </span>
            <h1 className="mt-4 text-xl font-extrabold text-ink">
              We are not in your area yet
            </h1>
            <p className="mt-1.5 max-w-xs text-sm text-muted">
              We deliver only within 5 km of the {town?.name ?? 'town'} hub.
            </p>
            <div className="mt-6 w-full space-y-2">
              <PrimaryButton onClick={() => void checkLocation()}>
                Check my location again
              </PrimaryButton>
              <SecondaryButton onClick={() => setWaitlistOpen(true)}>
                Tell me when you arrive
              </SecondaryButton>
            </div>
          </div>
        ) : null}

        {phase === 'denied' ? (
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-error-bg text-error">
              <MapPinOff className="h-8 w-8" aria-hidden="true" />
            </span>
            <h1 className="mt-4 text-xl font-extrabold text-ink">Location permission is off</h1>
            <p className="mt-1.5 max-w-xs text-sm text-muted">
              We cannot check the delivery area without it. Turn it on in phone settings.
            </p>
            <div className="mt-6 w-full space-y-2">
              <PrimaryButton onClick={() => void checkLocation()}>Try again</PrimaryButton>
              <SecondaryButton onClick={() => setPhase('intro')}>
                <Settings className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Open settings
              </SecondaryButton>
            </div>
          </div>
        ) : null}

        {phase === 'gps_off' ? (
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-warn-bg text-warn-ink">
              <Navigation className="h-8 w-8" aria-hidden="true" />
            </span>
            <h1 className="mt-4 text-xl font-extrabold text-ink">GPS is turned off</h1>
            <p className="mt-1.5 max-w-xs text-sm text-muted">
              {geoErrorMessage ?? 'Switch on location on your phone, then retry.'}
            </p>
            <div className="mt-6 w-full space-y-2">
              <PrimaryButton onClick={() => void checkLocation()}>Retry</PrimaryButton>
              {town ? (
                <SecondaryButton onClick={startShopping}>
                  Browse {town.name} store
                </SecondaryButton>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
