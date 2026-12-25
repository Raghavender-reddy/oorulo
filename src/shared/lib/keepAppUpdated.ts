/**
 * A phone that keeps the app open can run an old build for days, and one screen can
 * then look different from another phone. Whenever the app comes back to the screen:
 *  1. ask the browser to look for a new version, and
 *  2. compare this build with the live one; if they differ and the new version has not
 *     taken over within a few seconds, wipe the cached copy and reload.
 */

async function liveBuild(): Promise<string | null> {
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { build?: string };
    return typeof data.build === 'string' ? data.build : null;
  } catch {
    return null;
  }
}

async function hardReload(): Promise<void> {
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.unregister()));
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } finally {
    window.location.reload();
  }
}

export function keepAppUpdated(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  if (import.meta.env.DEV) return;

  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    window.location.reload();
  });

  const check = async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    await reg?.update();
    const live = await liveBuild();
    if (live && live !== __BUILD_ID__) {
      window.setTimeout(() => {
        void liveBuild().then((again) => {
          if (!reloading && again && again !== __BUILD_ID__) {
            reloading = true;
            void hardReload();
          }
        });
      }, 6000);
    }
  };

  void check();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void check();
  });
  window.setInterval(() => void check(), 10 * 60 * 1000);
}
