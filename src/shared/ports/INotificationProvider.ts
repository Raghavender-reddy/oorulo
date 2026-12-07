import type { DomainError, Result } from '@/shared/lib/result';

export type PushPlatform = 'ANDROID_PWA' | 'IOS_PWA' | 'DESKTOP_WEB';

export interface INotificationProvider {
  isSupported(): boolean;
  getPermissionStatus(): NotificationPermission | 'unsupported';
  registerDeviceToken(userId: string): Promise<Result<string, DomainError>>;
}
