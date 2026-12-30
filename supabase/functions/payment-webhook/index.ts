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
  // Constant-time compare so the signature cannot be guessed byte by byte.
  const a = new TextEncoder().encode(expected);
  const b = new TextEncoder().encode(signature.toLowerCase());
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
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

    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!UUID.test(orderId)) {
      return jsonResponse({ error: 'order_id is not valid' }, 400);
    }

    // The money must match the order and be in rupees, otherwise nothing is marked paid.
    const currency = String(payload.currency ?? 'INR').toUpperCase();
    const amountPaise = Number(payload.amount_paise);
    const isPaid = paymentStatus === 'CAPTURED' || paymentStatus === 'VERIFIED';
    if (isPaid) {
      if (currency !== 'INR') {
        return jsonResponse({ error: 'Unsupported currency' }, 400);
      }
      if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
        return jsonResponse({ error: 'amount_paise must be a positive whole number' }, 400);
      }
      const { data: order, error: orderErr } = await adminClient
        .from('orders')
        .select('id,total_paise,status,payment_status')
        .eq('id', orderId)
        .maybeSingle();
      if (orderErr || !order) {
        return jsonResponse({ error: 'Order not found' }, 404);
      }
      if (Number(order.total_paise) !== amountPaise) {
        return jsonResponse({ error: 'Amount does not match the order total' }, 422);
      }
      if (String(order.status) === 'CANCELLED') {
        return jsonResponse({ error: 'Order is cancelled' }, 409);
      }
    }

    // Idempotency: unique (provider, event_id). If processing fails below, the claim is released so the gateway can retry.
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

    const releaseClaim = async () => {
      await adminClient.from('payment_webhook_events').delete().eq('provider', provider).eq('event_id', eventId);
    };

    if (isPaid) {
      const { error: payErr } = await adminClient
        .from('payments')
        .update({ status: 'VERIFIED', external_ref: payload.external_ref ?? eventId })
        .eq('order_id', orderId);
      if (payErr) {
        await releaseClaim();
        return jsonResponse({ error: 'Could not record the payment' }, 500);
      }
      const { error: ordErr } = await adminClient
        .from('orders')
        .update({ payment_status: 'PAID' })
        .eq('id', orderId);
      if (ordErr) {
        await releaseClaim();
        return jsonResponse({ error: 'Could not mark the order paid' }, 500);
      }
      await adminClient.from('payment_transactions').insert({
        order_id: orderId,
        method: 'GATEWAY',
        amount_paise: amountPaise,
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
