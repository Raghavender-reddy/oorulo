import { useSyncExternalStore } from 'react';

/**
 * A phone that keeps the app open can run an old build for days. Whenever the app comes
 * back to the screen we look for a new version. If one exists we do NOT reload by ourselves
 * (that could wipe a half-filled form); we raise a flag, the update banner shows, and the
 * person taps Update when it suits them.
 */
let available = false;
const listeners = new Set<() => void>();

function setAvailable(value: boolean): void {
  if (available === value) return;
  available = value;
  listeners.forEach((fn) => fn());
}

export function useUpdateAvailable(): boolean {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => available,
    () => false,
  );
}

export function dismissUpdate(): void {
  setAvailable(false);
}

/** Wipes the cached copy of the app and reloads into the new version. */
export async function applyUpdate(): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } finally {
    window.location.reload();
  }
}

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

export function keepAppUpdated(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  if (import.meta.env.DEV) return;

  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) setAvailable(true);
  });

  const check = async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    await reg?.update();
    const live = await liveBuild();
    if (live && live !== __BUILD_ID__) setAvailable(true);
  };

  void check();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void check();
  });
  window.setInterval(() => void check(), 10 * 60 * 1000);
}
