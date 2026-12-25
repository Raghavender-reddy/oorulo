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

function keyToBytes(base64Url: string): ArrayBuffer {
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
  const { data: publicKey } = await client.rpc('get_push_public_key');
  if (typeof publicKey !== 'string' || publicKey.length === 0) {
    return 'Alerts are not set up yet. Please try again later.';
  }
  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  const sub =
    existing ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyToBytes(publicKey),
    }));
  const { error } = await client.rpc('save_push_subscription', {
    p_endpoint: sub.endpoint,
    p_p256dh: bufToB64(sub.getKey('p256dh')),
    p_auth: bufToB64(sub.getKey('auth')),
    p_user_agent: navigator.userAgent.slice(0, 200),
  });
  return error ? 'Could not save this phone for alerts. Please try again.' : null;
}

export async function disablePush(): Promise<void> {
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return;
  await getSupabaseClient().rpc('remove_push_subscription', { p_endpoint: sub.endpoint });
  await sub.unsubscribe();
}
