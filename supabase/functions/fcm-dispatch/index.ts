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

    // Authorize: only staff roles may notify other users; customers may only test/send to themselves
    if (targetUserId !== userData.user.id) {
      const { data: callerRoles, error: roleErr } = await adminClient
        .from('user_roles')
        .select('role_code')
        .eq('user_id', userData.user.id)
        .eq('is_active', true);

      const staffAllowed = new Set([
        'SUPER_ADMIN',
        'ADMIN',
        'OPERATIONS_MANAGER',
        'WAREHOUSE_MANAGER',
        'DELIVERY_SUPERVISOR',
        'CUSTOMER_SUPPORT',
        'FINANCE_MANAGER',
      ]);

      const hasStaffRole =
        !roleErr &&
        Array.isArray(callerRoles) &&
        callerRoles.some((r) => staffAllowed.has(String(r.role_code)));

      if (!hasStaffRole) {
        return jsonResponse({ error: 'Forbidden: staff role required to dispatch notifications' }, 403);
      }
    }

    // 1. Insert in-app notification row (Realtime delivers immediately)
    const { data: notifRow, error: notifErr } = await adminClient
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

    if (notifErr) {
      return jsonResponse({ error: notifErr.message }, 500);
    }

    // 2. Check registered FCM tokens (external FCM HTTP v1 push not wired yet)
    const { data: tokens, error: tokenErr } = await adminClient
      .from('push_tokens')
      .select('token, platform')
      .eq('user_id', targetUserId);
    if (tokenErr) {
      return jsonResponse({ error: tokenErr.message }, 500);
    }

    const fcmConfigured = Boolean(
      Deno.env.get('FCM_PROJECT_ID') &&
        Deno.env.get('FCM_CLIENT_EMAIL') &&
        Deno.env.get('FCM_PRIVATE_KEY'),
    );

    const { error: logErr } = await adminClient.from('notification_delivery_logs').insert({
      notification_id: notifRow?.id ?? null,
      user_id: targetUserId,
      channel: 'IN_APP',
      status: 'SENT',
      provider_response: fcmConfigured
        ? `In-app delivered; FCM external dispatch pending (${tokens?.length ?? 0} token(s))`
        : 'Delivered via Supabase Realtime in-app channel (FCM credentials not configured)',
    });
    if (logErr) {
      return jsonResponse({ error: logErr.message }, 500);
    }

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
