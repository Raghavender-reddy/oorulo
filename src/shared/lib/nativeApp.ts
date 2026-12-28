// Helpers for the Android app shell. The shell loads this same website inside a thin native
// wrapper. Google refuses to sign in inside such a wrapper, so the sign-in page opens in a
// system browser tab and Google sends the person back to the app through a link like
// manaoori://auth#access_token=...  On the plain website none of this runs.

export const NATIVE_AUTH_REDIRECT = 'manaoori://auth';

interface PluginHandle {
  remove: () => Promise<void> | void;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  isNative?: boolean;
  getPlatform?: () => string;
  registerPlugin?: <T>(name: string) => T;
  Plugins?: Record<string, unknown>;
}

interface AppPlugin {
  addListener: (event: 'appUrlOpen', cb: (data: { url: string }) => void) => Promise<PluginHandle>;
}

interface BrowserPlugin {
  open: (options: { url: string }) => Promise<void>;
  close: () => Promise<void>;
}

function capacitor(): CapacitorGlobal | null {
  if (typeof window === 'undefined') return null;
  return ((window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor ?? null);
}

export function isNativeApp(): boolean {
  const cap = capacitor();
  try {
    if (cap && (cap.isNativePlatform?.() || cap.isNative === true || cap.getPlatform?.() === 'android')) {
      return true;
    }
  } catch {
    // fall through to the bridge check
  }
  return typeof window !== 'undefined' && 'androidBridge' in window;
}

/** What the page can see of the app shell. Shown in the small build tag to help find problems. */
export function nativeBridgeSummary(): string {
  const cap = capacitor();
  if (!cap) return 'no Capacitor';
  const plugins = Object.keys(cap.Plugins ?? {}).join('+') || 'none';
  return `cap ${cap.getPlatform?.() ?? '?'}, reg ${cap.registerPlugin ? 'y' : 'n'}, plugins ${plugins}`;
}

/** True inside an Android WebView (the app shell), whether or not the native bridge is present. */
export function isAndroidWebView(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /; wv\)/.test(navigator.userAgent);
}

function plugin<T>(name: string): T | null {
  const cap = capacitor();
  if (!cap) return null;
  try {
    const ready = cap.Plugins?.[name];
    if (ready) return ready as T;
    return cap.registerPlugin ? cap.registerPlugin<T>(name) : null;
  } catch {
    return null;
  }
}

export async function openInSystemBrowser(url: string): Promise<boolean> {
  const browser = plugin<BrowserPlugin>('Browser');
  if (!browser) return false;
  try {
    await browser.open({ url });
    return true;
  } catch {
    return false;
  }
}

/** Calls onTokens when Google sends the person back to the app. Returns a function that stops listening. */
export async function listenForAuthRedirect(
  onTokens: (tokens: { accessToken: string; refreshToken: string; type: string | null }) => void,
): Promise<() => void> {
  const app = plugin<AppPlugin>('App');
  const browser = plugin<BrowserPlugin>('Browser');
  if (!app) return () => undefined;
  try {
    const handle = await app.addListener('appUrlOpen', ({ url }) => {
      if (!url.startsWith(NATIVE_AUTH_REDIRECT)) return;
      const hashPart = url.includes('#') ? url.slice(url.indexOf('#') + 1) : '';
      const queryPart = url.includes('?') ? url.slice(url.indexOf('?') + 1).split('#')[0] ?? '' : '';
      const params = new URLSearchParams(hashPart || queryPart);
      const accessToken = params.get('access_token');
      const refreshToken = params.get('refresh_token');
      void browser?.close().catch(() => undefined);
      if (accessToken && refreshToken) onTokens({ accessToken, refreshToken, type: params.get('type') });
    });
    return () => {
      void handle.remove();
    };
  } catch {
    return () => undefined;
  }
}
