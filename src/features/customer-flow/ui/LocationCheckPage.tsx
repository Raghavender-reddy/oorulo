import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTownContext } from '@/features/town-discovery';
import { LocAskScreen } from './LocAskScreen';
import { LocDeniedScreen } from './LocDeniedScreen';
import { LocFindScreen } from './LocFindScreen';
import { LocGpsOffScreen } from './LocGpsOffScreen';
import { LocOkScreen } from './LocOkScreen';
import { LocOutScreen } from './LocOutScreen';
import { LocPickFarScreen } from './LocPickFarScreen';
import { LocPickScreen } from './LocPickScreen';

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
    radiusKm,
    confirmDeliveryPin,
    activeTown,
    launchedTowns,
    setWaitlistOpen,
    supabaseConfigured,
  } = useTownContext();
  const [phase, setPhase] = useState<Phase>('intro');
  const [attemptStarted, setAttemptStarted] = useState(false);
  const [pinChecking, setPinChecking] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  const town = activeTown ?? launchedTowns[0] ?? null;

  useEffect(() => {
    if (phase !== 'locating' || !attemptStarted) {
      return;
    }
    if (geoStatus === 'denied') {
      setAttemptStarted(false);
      setPhase('denied');
    } else if (geoStatus === 'error') {
      setAttemptStarted(false);
      setPhase('gps_off');
    }
  }, [geoStatus, phase, attemptStarted]);

  const checkLocation = async () => {
    setAttemptStarted(false);
    setPhase('locating');
    if (!supabaseConfigured) {
      setPhase(town ? 'inside' : 'outside');
      return;
    }
    setAttemptStarted(true);
    const result = await resolveFromGps();
    if (result?.matched) {
      setAttemptStarted(false);
      setPhase('inside');
    } else if (result) {
      setAttemptStarted(false);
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
        onBrowse={startShopping}
      />
    );
  }

  if (phase === 'pick') {
    if (!town) {
      return (
        <LocOutScreen
          townName={undefined}
          radiusKm={radiusKm}
          onCheckAgain={() => void checkLocation()}
          onNotify={() => setWaitlistOpen(true)}
          onPickPlace={() => setPhase('intro')}
          onBrowse={startShopping}
        />
      );
    }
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
        onPickPlace={town ? () => setPhase('pick') : undefined}
        onBrowse={startShopping}
      />
    );
  }

  if (phase === 'gps_off') {
    return (
      <LocGpsOffScreen
        onRetry={() => void checkLocation()}
        onPickPlace={town ? () => setPhase('pick') : undefined}
        onBrowse={startShopping}
      />
    );
  }

  return null;
}
