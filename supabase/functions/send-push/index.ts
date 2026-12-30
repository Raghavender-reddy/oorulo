// Web push sender. Creates its own VAPID keys the first time (kept in public.push_keys).
//   POST  (from the database trigger, header x-push-secret) -> push to a user's phones
//   GET   ?action=public-key                                -> the public key the app subscribes with
// Optional function secrets: VAPID_SUBJECT. The shared secret is platform_settings.push_function_secret.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import webpush from 'npm:web-push@3.6.7';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(v: string): Uint8Array {
  const pad = '='.repeat((4 - (v.length % 4)) % 4);
  const raw = atob((v + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function getKeys(admin: ReturnType<typeof createClient>) {
  const read = async () => {
    const { data } = await admin.from('push_keys').select('public_key, private_key').eq('id', 1).maybeSingle();
    return data as { public_key: string; private_key: string } | null;
  };
  const existing = await read();
  if (existing) return existing;

  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const x = fromB64url(jwk.x ?? '');
  const y = fromB64url(jwk.y ?? '');
  const pub = new Uint8Array(65);
  pub[0] = 4;
  pub.set(x, 1);
  pub.set(y, 33);
  await admin
    .from('push_keys')
    .upsert({ id: 1, public_key: b64url(pub), private_key: jwk.d ?? '' }, { onConflict: 'id', ignoreDuplicates: true });
  return (await read()) as { public_key: string; private_key: string };
}


// ---- Android app push (Firebase Cloud Messaging, HTTP v1) ----
// Needs the function secret FCM_SERVICE_ACCOUNT (the Firebase service account JSON). Without it, the app push is skipped.
let fcmCache: { token: string; exp: number } | null = null;

function pemToDer(pem: string): ArrayBuffer {
  const b64 = pem.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out.buffer as ArrayBuffer;
}

async function fcmAccessToken(account: { client_email: string; private_key: string }): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (fcmCache && fcmCache.exp - 60 > now) return fcmCache.token;
  const enc = new TextEncoder();
  const header = b64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = b64url(
    enc.encode(
      JSON.stringify({
        iss: account.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
      }),
    ),
  );
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToDer(account.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(`${header}.${claim}`)));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claim}.${b64url(sig)}`,
    }),
  });
  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) throw new Error('fcm-auth-failed');
  fcmCache = { token: json.access_token, exp: now + (json.expires_in ?? 3600) };
  return json.access_token;
}

async function sendToApps(
  admin: ReturnType<typeof createClient>,
  userId: string,
  title: string,
  body: string,
  url: string,
  tag: string,
  errors: string[],
): Promise<number> {
  const raw = Deno.env.get('FCM_SERVICE_ACCOUNT');
  if (!raw) return 0;
  const { data: tokens } = await admin.from('push_tokens').select('id, token').eq('user_id', userId).eq('platform', 'ANDROID_APP');
  if (!tokens || tokens.length === 0) return 0;
  let account: { project_id: string; client_email: string; private_key: string };
  try {
    account = JSON.parse(raw);
  } catch {
    errors.push('fcm-secret-invalid');
    return 0;
  }
  let accessToken: string;
  try {
    accessToken = await fcmAccessToken(account);
  } catch (e) {
    errors.push((e as Error).message);
    return 0;
  }
  let sent = 0;
  await Promise.all(
    tokens.map(async (t) => {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            token: t.token,
            notification: { title, body },
            data: { url, tag },
            android: { priority: 'HIGH', notification: { channel_id: 'orders', tag, sound: 'default' } },
          },
        }),
      });
      if (res.ok) {
        sent += 1;
      } else {
        const text = await res.text();
        errors.push(`fcm-${res.status}`);
        if (res.status === 404 || text.includes('UNREGISTERED')) await admin.from('push_tokens').delete().eq('id', t.id);
      }
    }),
  );
  return sent;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');

  if (req.method === 'GET') {
    if (new URL(req.url).searchParams.get('action') !== 'public-key') {
      return new Response('Not found', { status: 404, headers: cors });
    }
    const keys = await getKeys(admin);
    return new Response(JSON.stringify({ publicKey: keys.public_key }), {
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  }

  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors });

  const { data: setting } = await admin.from('platform_settings').select('value').eq('key', 'push_function_secret').maybeSingle();
  const expected = (setting?.value as string | undefined) ?? Deno.env.get('PUSH_SECRET');
  if (!expected || req.headers.get('x-push-secret') !== expected) {
    return new Response('Unauthorized', { status: 401, headers: cors });
  }

  const { user_id, title, body, type, reference_id } = await req.json();
  if (!user_id || !title) return new Response('Bad request', { status: 400, headers: cors });

  const keys = await getKeys(admin);
  webpush.setVapidDetails(
    Deno.env.get('VAPID_SUBJECT') ?? 'https://oorulo.raghavreddy324.workers.dev',
    keys.public_key,
    keys.private_key,
  );

  const { data: subs } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', user_id);
  const url = type === 'DELIVERY_UPDATE' || type === 'DELIVERY' ? '/delivery' : type === 'PROMO' ? '/' : '/orders';
  const payload = JSON.stringify({ title, body, url, tag: reference_id ?? type ?? 'mana-oori' });

  let sent = 0;
  const errors: string[] = [];
  await Promise.all(
    (subs ?? []).map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
          TTL: 3600,
          urgency: 'high',
        });
        sent += 1;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        errors.push(String(code ?? (e as Error).message));
        if (code === 404 || code === 410) await admin.from('push_subscriptions').delete().eq('id', s.id);
      }
    }),
  );
  const appSent = await sendToApps(admin, user_id, title, body ?? '', url, String(reference_id ?? type ?? 'mana-oori'), errors);
  return new Response(JSON.stringify({ sent, appSent, errors }), { headers: { ...cors, 'Content-Type': 'application/json' } });
});
