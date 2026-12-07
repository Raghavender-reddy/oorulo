import { useCallback, useEffect, useState } from 'react';

export type PwaPlatformType = 'ios-safari' | 'android-chromium' | 'other';

export interface PwaPlatformDetection {
  readonly platform: PwaPlatformType;
  readonly isIosSafari: boolean;
  readonly isStandalone: boolean;
}

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

const IOS_BANNER_DISMISSED_KEY = 'townmarket_ios_install_banner_dismissed_v1';

export function detectPwaPlatform(
  userAgent: string,
  isStandalone: boolean,
  maxTouchPoints = 0,
): PwaPlatformDetection {
  const ua = userAgent || '';
  const isIosDevice =
    /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isWebkitSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua);

  const isIosSafari = isIosDevice && isWebkitSafari;

  if (isIosSafari) {
    return { platform: 'ios-safari', isIosSafari: true, isStandalone };
  }

  if (isAndroid || /Chrome|Chromium|Edg\//i.test(ua)) {
    return { platform: 'android-chromium', isIosSafari: false, isStandalone };
  }

  return { platform: 'other', isIosSafari: false, isStandalone };
}

function readIsStandalone(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const displayStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  return Boolean(nav.standalone === true || displayStandalone);
}

function readDismissedFlag(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    return window.localStorage.getItem(IOS_BANNER_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export interface UsePwaInstallResult {
  readonly platformInfo: PwaPlatformDetection;
  readonly canPromptInstall: boolean;
  readonly showIosBanner: boolean;
  readonly promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  readonly dismissIosBanner: () => void;
}

export function usePwaInstall(): UsePwaInstallResult {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(() => readIsStandalone());
  const [iosDismissed, setIosDismissed] = useState<boolean>(() => readDismissedFlag());

  const platformInfo = detectPwaPlatform(
    typeof navigator !== 'undefined' ? navigator.userAgent : '',
    isStandalone,
    typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0,
  );

  useEffect(() => {
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) {
      return 'unavailable';
    }
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    setDeferredPrompt(null);
    if (choice.outcome === 'accepted') {
      setIsStandalone(true);
    }
    return choice.outcome;
  }, [deferredPrompt]);

  const dismissIosBanner = useCallback(() => {
    setIosDismissed(true);
    try {
      window.localStorage.setItem(IOS_BANNER_DISMISSED_KEY, '1');
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }, []);

  return {
    platformInfo,
    canPromptInstall: deferredPrompt !== null && !isStandalone,
    showIosBanner: platformInfo.isIosSafari && !isStandalone && !iosDismissed,
    promptInstall,
    dismissIosBanner,
  };
}
