import { MapPin, Navigation } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTownContext } from '@/features/town-discovery';
import { LocAskScreen } from './LocAskScreen';
import { LocDeniedScreen } from './LocDeniedScreen';
import { LocFindScreen } from './LocFindScreen';
import { LocOkScreen } from './LocOkScreen';
import { LocOutScreen } from './LocOutScreen';
import { LocPickFarScreen } from './LocPickFarScreen';
import { LocPickScreen } from './LocPickScreen';
import { PrimaryButton, SecondaryButton } from './kit';

type Phase =
  | 'intro'
  | 'locating'
  | 'inside'
  | 'outside'
  | 'denied'
  | 'gps_off'
  | 'pick'
  | 'pick_far';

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
    radiusKm,
    confirmDeliveryPin,
    activeTown,
    launchedTowns,
    setWaitlistOpen,
    supabaseConfigured,
  } = useTownContext();
  const [phase, setPhase] = useState<Phase>('intro');
  const [pinChecking, setPinChecking] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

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

  const confirmPlace = async (place: {
    readonly lat: number;
    readonly lng: number;
    readonly label: string | null;
  }) => {
    setPinChecking(true);
    setPinError(null);
    const outcome = await confirmDeliveryPin(place.lat, place.lng, place.label);
    setPinChecking(false);
    if (outcome === 'ok') {
      startShopping();
    } else if (outcome === 'far') {
      setPhase('pick_far');
    } else {
      setPinError('Could not check that place. Check your connection and try again.');
    }
  };

  const startShopping = () => {
    const slug = (activeTown ?? launchedTowns[0])?.slug;
    navigate(slug ? `/t/${slug}` : '/home', { replace: true });
  };

  if (phase === 'intro') {
    return (
      <LocAskScreen
        onAllow={() => void checkLocation()}
        onDeny={() => setPhase('denied')}
      />
    );
  }

  if (phase === 'locating') {
    return <LocFindScreen />;
  }

  if (phase === 'inside') {
    return <LocOkScreen townName={town?.name} radiusKm={radiusKm} onStartShopping={startShopping} />;
  }

  if (phase === 'outside') {
    return (
      <LocOutScreen
        townName={town?.name}
        radiusKm={radiusKm}
        onCheckAgain={() => void checkLocation()}
        onNotify={() => setWaitlistOpen(true)}
        onPickPlace={() => setPhase('pick')}
      />
    );
  }

  if (phase === 'pick' && town) {
    return (
      <LocPickScreen
        townName={town.name}
        center={{ lat: town.lat, lng: town.lng }}
        checking={pinChecking}
        errorMessage={pinError}
        onBack={() => setPhase('outside')}
        onConfirm={(place) => void confirmPlace(place)}
      />
    );
  }

  if (phase === 'pick_far') {
    return (
      <LocPickFarScreen
        radiusKm={radiusKm}
        townName={town?.name}
        onMovePin={() => setPhase('pick')}
        onBack={() => setPhase('outside')}
      />
    );
  }

  if (phase === 'denied') {
    return (
      <LocDeniedScreen
        onOpenSettings={() => setPhase('intro')}
        onTryAgain={() => void checkLocation()}
      />
    );
  }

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
              {town ? `${town.name} hub · ${radiusKm ?? 5} km delivery` : 'Find your delivery hub'}
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between px-5 py-6">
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
                <SecondaryButton onClick={() => setPhase('pick')}>
                  Deliver to a place in {town.name}
                </SecondaryButton>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
