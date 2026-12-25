import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';

export type PushState = 'unsupported' | 'blocked' | 'off' | 'on';

export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function keyToBytes(rawKey: string): ArrayBuffer {
  const base64Url = rawKey.replace(/["'\s]/g, '');
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(base64Url)) {
    throw new Error('the push key saved in the database is not a valid VAPID public key');
  }
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out.buffer as ArrayBuffer;
}

function bufToB64(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s);
}

export async function getPushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return sub && Notification.permission === 'granted' ? 'on' : 'off';
  } catch {
    return 'off';
  }
}

/** Ask permission, subscribe this phone and save it. Returns an error message or null. */
export async function enablePush(): Promise<string | null> {
  if (!pushSupported() || !isSupabaseConfigured()) {
    return 'This phone or browser cannot show alerts.';
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return 'Alerts are blocked. Allow notifications for this app in your phone settings.';
  }
  const client = getSupabaseClient();
  let publicKey: string | null = null;
  const { data: storedKey, error: keyError } = await client.rpc('get_push_public_key');
  if (keyError) {
    return `Alerts are not ready: ${keyError.message}`;
  }
  if (typeof storedKey === 'string' && storedKey.length > 0) {
    publicKey = storedKey;
  } else {
    // First time: the server function creates the key pair and returns the public key.
    try {
      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL ?? ''}/functions/v1/send-push?action=public-key`,
        { headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY ?? '' } },
      );
      if (res.ok) {
        const body = (await res.json()) as { publicKey?: string };
        publicKey = body.publicKey ?? null;
      }
    } catch {
      publicKey = null;
    }
  }
  if (!publicKey) {
    return 'Alerts are not set up yet: the send-push function is not deployed.';
  }
  const reg = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 8000)),
  ]);
  if (!reg) {
    return 'The app is still starting up. Close it fully, open it again and retry.';
  }
  let sub: PushSubscription;
  try {
    sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyToBytes(publicKey),
      }));
  } catch (e) {
    return `This phone refused the alert setup: ${e instanceof Error ? e.message : 'unknown error'}`;
  }
  const { error } = await client.rpc('save_push_subscription', {
    p_endpoint: sub.endpoint,
    p_p256dh: bufToB64(sub.getKey('p256dh')),
    p_auth: bufToB64(sub.getKey('auth')),
    p_user_agent: navigator.userAgent.slice(0, 200),
  });
  return error ? `Could not save this phone: ${error.message}` : null;
}

export async function disablePush(): Promise<void> {
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return;
  await getSupabaseClient().rpc('remove_push_subscription', { p_endpoint: sub.endpoint });
  await sub.unsubscribe();
}
