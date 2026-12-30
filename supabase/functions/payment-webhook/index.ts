import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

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

    // Verify order exists & amount matches before recording idempotency event.
    const { data: orderRow, error: orderErr } = await adminClient
      .from('orders')
      .select('id, total_paise, status, payment_status')
      .eq('id', orderId)
      .maybeSingle();

    if (orderErr || !orderRow) {
      return jsonResponse({ error: 'Order not found' }, 404);
    }

    const payloadAmount = Number(payload.amount_paise ?? NaN);
    if (paymentStatus === 'CAPTURED' || paymentStatus === 'VERIFIED') {
      if (!Number.isFinite(payloadAmount) || payloadAmount !== Number(orderRow.total_paise)) {
        return jsonResponse({ error: 'Payment amount mismatch' }, 400);
      }
      if (orderRow.status === 'CANCELLED') {
        return jsonResponse({ error: 'Cannot mark cancelled order as PAID' }, 409);
      }
    }

    // Check duplicate event idempotently
    const { data: existingEvent } = await adminClient
      .from('payment_webhook_events')
      .select('id')
      .eq('provider', provider)
      .eq('event_id', eventId)
      .maybeSingle();
    if (existingEvent) {
      return jsonResponse({ idempotent: true, message: 'Event already processed' }, 200);
    }

    if (paymentStatus === 'CAPTURED' || paymentStatus === 'VERIFIED') {
      const { error: pErr } = await adminClient
        .from('payments')
        .update({ status: 'VERIFIED', external_ref: payload.external_ref ?? eventId })
        .eq('order_id', orderId);
      if (pErr) return jsonResponse({ error: pErr.message }, 500);

      const { error: oErr } = await adminClient
        .from('orders')
        .update({ payment_status: 'PAID' })
        .eq('id', orderId)
        .neq('status', 'CANCELLED');
      if (oErr) return jsonResponse({ error: oErr.message }, 500);

      const { error: txErr } = await adminClient.from('payment_transactions').insert({
        order_id: orderId,
        method: 'GATEWAY',
        amount_paise: payloadAmount,
        status: 'COMPLETED',
        reference_note: String(payload.external_ref ?? eventId),
      });
      if (txErr) return jsonResponse({ error: txErr.message }, 500);
    } else if (paymentStatus === 'FAILED') {
      const { error: pErr } = await adminClient
        .from('payments')
        .update({ status: 'FAILED', external_ref: payload.external_ref ?? eventId })
        .eq('order_id', orderId)
        .neq('status', 'VERIFIED');
      if (pErr) return jsonResponse({ error: pErr.message }, 500);
    }

    const { error: eventErr } = await adminClient.from('payment_webhook_events').insert({
      provider,
      event_id: eventId,
      payload,
    });
    if (eventErr && eventErr.code !== '23505') {
      return jsonResponse({ error: eventErr.message }, 500);
    }

    return jsonResponse({ processed: true, eventId, orderId });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : 'Webhook error' }, 500);
  }
});
