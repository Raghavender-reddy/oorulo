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
  const [pinChecking, setPinChecking] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [checkedNote, setCheckedNote] = useState<string | null>(null);

  const town = activeTown ?? launchedTowns[0] ?? null;
  const setupNote = !supabaseConfigured
    ? 'This build is not connected to the server (missing configuration).'
    : town === null
      ? 'Could not load the town list. Check your internet connection and try again.'
      : null;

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
      const km = result.distance_km;
      const time = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
      setCheckedNote(
        km !== null && km !== undefined
          ? `Checked at ${time}: you are about ${Math.round(km)} km from the hub.`
          : `Checked at ${time}: your location is outside our area.`,
      );
      setPhase('outside');
    } else {
      // No fix at all. Never sit on the spinner: the status effect above only fires when the
      // status changes, so on a second attempt it would stay silent and leave a blank wait.
      let denied = false;
      try {
        const permission = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
        denied = permission?.state === 'denied';
      } catch {
        denied = false;
      }
      setPhase(denied ? 'denied' : 'gps_off');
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
        checkedNote={setupNote ?? checkedNote}
        onCheckAgain={() => void checkLocation()}
        onNotify={() => setWaitlistOpen(true)}
        onPickPlace={town ? () => setPhase('pick') : undefined}
        onBrowse={startShopping}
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

  // Anything else (for example the map picker before the town list has loaded): never show a blank page.
  return (
    <LocOutScreen
      townName={town?.name}
      radiusKm={radiusKm}
      onCheckAgain={() => void checkLocation()}
      onNotify={() => setWaitlistOpen(true)}
      onPickPlace={town ? () => setPhase('pick') : undefined}
      onBrowse={startShopping}
    />
  );
}
