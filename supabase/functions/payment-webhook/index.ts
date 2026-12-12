import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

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
  return expected === signature;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const rawBody = await req.text();
    const webhookSecret = Deno.env.get('PAYMENT_WEBHOOK_SECRET');
    const signature = req.headers.get('x-webhook-signature') ?? '';

    if (!webhookSecret) {
      return jsonResponse({ error: 'Payment webhook gateway is not configured' }, 503);
    }

    if (!(await verifyHmacSignature(webhookSecret, rawBody, signature))) {
      return jsonResponse({ error: 'Invalid webhook signature' }, 401);
    }

    const payload = JSON.parse(rawBody);
    const provider = String(payload.provider ?? 'UPI_GATEWAY');
    const eventId = String(payload.event_id ?? '');
    const orderId = String(payload.order_id ?? '');
    const paymentStatus = String(payload.status ?? '');

    if (!eventId || !orderId) {
      return jsonResponse({ error: 'event_id and order_id are required' }, 400);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    // Idempotency check via unique (provider, event_id)
    const { error: eventErr } = await adminClient.from('payment_webhook_events').insert({
      provider,
      event_id: eventId,
      payload,
    });

    if (eventErr) {
      if (eventErr.code === '23505') {
        return jsonResponse({ idempotent: true, message: 'Event already processed' }, 200);
      }
      return jsonResponse({ error: eventErr.message }, 400);
    }

    if (paymentStatus === 'CAPTURED' || paymentStatus === 'VERIFIED') {
      await adminClient
        .from('payments')
        .update({ status: 'VERIFIED', external_ref: payload.external_ref ?? eventId })
        .eq('order_id', orderId);
      await adminClient
        .from('orders')
        .update({ payment_status: 'PAID' })
        .eq('id', orderId);
      await adminClient.from('payment_transactions').insert({
        order_id: orderId,
        method: 'GATEWAY',
        amount_paise: Number(payload.amount_paise ?? 0),
        status: 'COMPLETED',
        reference_note: String(payload.external_ref ?? eventId),
      });
    } else if (paymentStatus === 'FAILED') {
      await adminClient
        .from('payments')
        .update({ status: 'FAILED', external_ref: payload.external_ref ?? eventId })
        .eq('order_id', orderId);
    }

    return jsonResponse({ processed: true, eventId, orderId });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : 'Webhook error' }, 500);
  }
});
