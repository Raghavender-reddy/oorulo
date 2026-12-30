import type { SupabaseClient } from '@supabase/supabase-js';
import { getApps, initializeApp } from 'firebase/app';
import { getMessaging, getToken, isSupported as isFcmSupported } from 'firebase/messaging';
import {
  NetworkError,
  ValidationError,
  err,
  mapPostgrestError,
  ok,
  type DomainError,
  type Result,
} from '@/shared/lib/result';
import type { INotificationProvider, PushPlatform } from '@/shared/ports/INotificationProvider';

function resolvePushPlatform(): PushPlatform {
  if (typeof window === 'undefined') {
    return 'DESKTOP_WEB';
  }
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return 'IOS_PWA';
  }
  if (/Android/i.test(ua)) {
    return 'ANDROID_PWA';
  }
  return 'DESKTOP_WEB';
}

export class FcmNotificationAdapter implements INotificationProvider {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  public isSupported(): boolean {
    return typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator;
  }

  public getPermissionStatus(): NotificationPermission | 'unsupported' {
    if (!this.isSupported()) {
      return 'unsupported';
    }
    return Notification.permission;
  }

  public async registerDeviceToken(userId: string): Promise<Result<string, DomainError>> {
    if (!this.isSupported()) {
      return err(new ValidationError('Push notifications are not supported on this browser'));
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return err(new ValidationError('Notification permission was not granted'));
    }

    const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
    const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
    const messagingSenderId = import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID;
    const appId = import.meta.env.VITE_FIREBASE_APP_ID;
    const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY;

    if (!apiKey || !projectId || !messagingSenderId || !appId || !vapidKey) {
      return err(
        new ValidationError(
          'Push alerts are not configured yet. In-app order updates still appear automatically.',
        ),
      );
    }

    try {
      const supported = await isFcmSupported();
      if (!supported) {
        return err(
          new ValidationError(
            'Background push alerts are unsupported on this browser. In-app updates remain active.',
          ),
        );
      }

      const app =
        getApps()[0] ??
        initializeApp({
          apiKey,
          authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
          projectId,
          storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
          messagingSenderId,
          appId,
        });

      const messaging = getMessaging(app);
      const token = await getToken(messaging, { vapidKey });

      if (!token) {
        return err(new NetworkError('Could not retrieve FCM push token'));
      }

      const { error } = await this.client.from('push_tokens').upsert(
        {
          user_id: userId,
          token,
          platform: resolvePushPlatform(),
        },
        { onConflict: 'token' },
      );

      if (error) {
        return err(mapPostgrestError(error, 'registerDeviceToken'));
      }

      return ok(token);
    } catch (caught) {
      return err(new NetworkError('Failed to register push alerts', caught));
    }
  }
}
