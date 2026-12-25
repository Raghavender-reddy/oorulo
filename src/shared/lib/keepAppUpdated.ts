/**
 * A phone that keeps the app open can run an old build for days. Check for a new
 * version whenever the app comes back to the screen, and reload once when one takes over.
 */
export function keepAppUpdated(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    window.location.reload();
  });
  const check = () => {
    void navigator.serviceWorker.getRegistration().then((reg) => reg?.update());
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
  window.setInterval(check, 15 * 60 * 1000);
}
