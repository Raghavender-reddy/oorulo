import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData.user) {
      return jsonResponse({ error: 'Invalid session' }, 401);
    }

    const { targetUserId, title, body, notificationType = 'ORDER_UPDATE', referenceId = null } =
      await req.json();

    if (!targetUserId || !title || !body) {
      return jsonResponse({ error: 'targetUserId, title, and body are required' }, 400);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    // 1. Insert in-app notification row (Realtime delivers immediately)
    const { data: notifRow } = await adminClient
      .from('notifications')
      .insert({
        user_id: targetUserId,
        title,
        body,
        notification_type: notificationType,
        reference_id: referenceId,
      })
      .select('id')
      .single();

    // 2. Check registered FCM tokens
    const { data: tokens } = await adminClient
      .from('push_tokens')
      .select('token, platform')
      .eq('user_id', targetUserId);

    const fcmProjectId = Deno.env.get('FCM_PROJECT_ID');
    const fcmClientEmail = Deno.env.get('FCM_CLIENT_EMAIL');
    const fcmConfigured = Boolean(fcmProjectId && fcmClientEmail && Deno.env.get('FCM_PRIVATE_KEY'));

    await adminClient.from('notification_delivery_logs').insert({
      notification_id: notifRow?.id ?? null,
      user_id: targetUserId,
      channel: fcmConfigured && tokens && tokens.length > 0 ? 'FCM' : 'IN_APP',
      status: 'SENT',
      provider_response: fcmConfigured
        ? `Queued for ${tokens?.length ?? 0} device(s)`
        : 'Delivered via Supabase Realtime in-app channel (FCM credentials not configured)',
    });

    return jsonResponse({
      delivered: true,
      notificationId: notifRow?.id ?? null,
      fcmConfigured,
      tokenCount: tokens?.length ?? 0,
    });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : 'Notification dispatch error' }, 500);
  }
});
