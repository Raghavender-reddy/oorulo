import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { jsonResponse, requirePost } from '../_shared/cors.ts';

const ALLOWED_TYPES = new Set([
  'ORDER_UPDATE',
  'DELIVERY_UPDATE',
  'SUPPORT',
  'PROMO',
  'SYSTEM',
  'STOCK_ALERT',
]);

Deno.serve(async (req) => {
  const pre = requirePost(req);
  if (pre) return pre;

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Unauthorized' }, 401, req);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    if (!supabaseUrl || !serviceRoleKey || !supabaseAnonKey) {
      return jsonResponse({ error: 'Notification service is not configured' }, 503, req);
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData.user) {
      return jsonResponse({ error: 'Invalid session' }, 401, req);
    }

    const payload = await req.json();
    const targetUserId = typeof payload.targetUserId === 'string' ? payload.targetUserId.trim() : '';
    const title = typeof payload.title === 'string' ? payload.title.trim() : '';
    const body = typeof payload.body === 'string' ? payload.body.trim() : '';
    const notificationType =
      typeof payload.notificationType === 'string' && ALLOWED_TYPES.has(payload.notificationType)
        ? payload.notificationType
        : 'ORDER_UPDATE';
    const referenceId =
      typeof payload.referenceId === 'string' && payload.referenceId.length <= 120
        ? payload.referenceId
        : null;

    if (!targetUserId || !title || !body) {
      return jsonResponse({ error: 'targetUserId, title, and body are required' }, 400, req);
    }
    if (title.length > 120 || body.length > 500) {
      return jsonResponse({ error: 'title or body exceeds maximum length' }, 400, req);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    // Authorize: only staff roles may notify other users; customers may only send to themselves
    if (targetUserId !== userData.user.id) {
      const { data: callerRoles, error: roleErr } = await adminClient
        .from('user_roles')
        .select('role:roles(code)')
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
        callerRoles.some((r) => {
          const roleObj = r.role as { code?: string } | { code?: string }[] | null;
          const code = Array.isArray(roleObj) ? roleObj[0]?.code : roleObj?.code;
          return staffAllowed.has(String(code ?? ''));
        });

      if (!hasStaffRole) {
        return jsonResponse({ error: 'Forbidden: staff role required to dispatch notifications' }, 403, req);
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
      console.error('[fcm-dispatch] insert notification', notifErr);
      return jsonResponse({ error: 'Failed to store notification' }, 500, req);
    }

    // 2. External FCM HTTP v1 push is planned for Phase 1; report status honestly.
    const { data: tokens, error: tokenErr } = await adminClient
      .from('push_tokens')
      .select('token, platform')
      .eq('user_id', targetUserId);
    if (tokenErr) {
      console.error('[fcm-dispatch] fetch tokens', tokenErr);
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
        ? `In-app delivered; FCM HTTP v1 push not implemented yet (${tokens?.length ?? 0} token(s))`
        : 'In-app delivered via Supabase Realtime (FCM not configured)',
    });
    if (logErr) {
      console.error('[fcm-dispatch] delivery log', logErr);
    }

    return jsonResponse(
      {
        delivered: true,
        channel: 'IN_APP',
        notificationId: notifRow?.id ?? null,
        fcmConfigured,
        fcmSent: false,
        fcmStatus: 'NOT_IMPLEMENTED',
        tokenCount: tokens?.length ?? 0,
      },
      200,
      req,
    );
  } catch (err) {
    console.error('[fcm-dispatch]', err);
    return jsonResponse({ error: 'Notification dispatch failed' }, 500, req);
  }
});
