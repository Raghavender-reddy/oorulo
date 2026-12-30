import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { jsonResponse, requirePost } from '../_shared/cors.ts';

const ALLOWED_PROVIDERS = new Set(['UPI_GATEWAY', 'RAZORPAY', 'PHONEPE', 'MANUAL']);
const MAX_CLOCK_SKEW_SECONDS = 300;

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyHmacSignature(secret: string, payload: string, signature: string): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const expected = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return timingSafeEqualHex(expected, signature.trim().toLowerCase());
}

Deno.serve(async (req) => {
  const pre = requirePost(req);
  if (pre) return pre;

  try {
    const rawBody = await req.text();
    const webhookSecret = Deno.env.get('PAYMENT_WEBHOOK_SECRET');
    const signature = req.headers.get('x-webhook-signature') ?? '';
    const timestampHeader = req.headers.get('x-webhook-timestamp');

    if (!webhookSecret) {
      return jsonResponse({ error: 'Payment webhook gateway is not configured' }, 503, req);
    }

    if (timestampHeader) {
      const ts = Number(timestampHeader);
      const nowSec = Math.floor(Date.now() / 1000);
      if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > MAX_CLOCK_SKEW_SECONDS) {
        return jsonResponse({ error: 'Webhook timestamp outside allowed window' }, 401, req);
      }
    }

    if (!(await verifyHmacSignature(webhookSecret, rawBody, signature))) {
      return jsonResponse({ error: 'Invalid webhook signature' }, 401, req);
    }

    let payload: Record<string, unknown>;
    try {
      const parsed = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return jsonResponse({ error: 'Invalid JSON payload' }, 400, req);
      }
      payload = parsed as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: 'Malformed JSON payload' }, 400, req);
    }

    const provider = typeof payload.provider === 'string' ? payload.provider.toUpperCase() : 'UPI_GATEWAY';
    const eventId = typeof payload.event_id === 'string' ? payload.event_id.trim() : '';
    const orderId = typeof payload.order_id === 'string' ? payload.order_id.trim() : '';
    const paymentStatus = typeof payload.status === 'string' ? payload.status.toUpperCase() : '';
    const externalRef =
      typeof payload.external_ref === 'string' && payload.external_ref.trim()
        ? payload.external_ref.trim()
        : eventId;
    const amountPaise = Number(payload.amount_paise ?? NaN);

    if (!ALLOWED_PROVIDERS.has(provider)) {
      return jsonResponse({ error: 'Unsupported payment provider' }, 400, req);
    }
    if (!eventId || !orderId || !paymentStatus) {
      return jsonResponse({ error: 'event_id, order_id, and status are required' }, 400, req);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: 'Payment webhook backend is not configured' }, 503, req);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: result, error: rpcErr } = await adminClient.rpc('process_payment_webhook_atomic', {
      p_provider: provider,
      p_event_id: eventId,
      p_order_id: orderId,
      p_status: paymentStatus,
      p_amount_paise: Number.isFinite(amountPaise) ? Math.trunc(amountPaise) : null,
      p_external_ref: externalRef,
      p_payload: payload,
    });

    if (rpcErr) {
      console.error('[payment-webhook] rpc error', rpcErr);
      const code = rpcErr.code ?? '';
      if (code === 'P0004') return jsonResponse({ error: 'Order not found' }, 404, req);
      if (code === 'P0002') return jsonResponse({ error: 'Invalid payment payload' }, 400, req);
      if (code === 'P0009') return jsonResponse({ error: 'Order state conflict' }, 409, req);
      return jsonResponse({ error: 'Webhook processing failed' }, 500, req);
    }

    return jsonResponse(result ?? { processed: true, eventId, orderId }, 200, req);
  } catch (err) {
    console.error('[payment-webhook]', err);
    return jsonResponse({ error: 'Webhook processing failed' }, 500, req);
  }
});
