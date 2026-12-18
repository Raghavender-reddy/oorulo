import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTownContext } from '@/features/town-discovery';
import { LocAskScreen } from './LocAskScreen';
import { LocDeniedScreen } from './LocDeniedScreen';
import { LocFindScreen } from './LocFindScreen';
import { LocGpsOffScreen } from './LocGpsOffScreen';
import { LocOkScreen } from './LocOkScreen';
import { LocOutScreen } from './LocOutScreen';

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
    radiusKm,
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

  if (phase === 'gps_off') {
    return <LocGpsOffScreen onRetry={() => void checkLocation()} />;
  }

  return null;
}
