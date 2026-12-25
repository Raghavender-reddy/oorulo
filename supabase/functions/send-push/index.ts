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
  const url = type === 'DELIVERY_UPDATE' || type === 'DELIVERY' ? '/delivery' : '/orders';
  const payload = JSON.stringify({ title, body, url, tag: reference_id ?? type ?? 'mana-oori' });

  let sent = 0;
  const errors: string[] = [];
  for (const s of subs ?? []) {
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
  }
  return new Response(JSON.stringify({ sent, errors }), { headers: { ...cors, 'Content-Type': 'application/json' } });
});
