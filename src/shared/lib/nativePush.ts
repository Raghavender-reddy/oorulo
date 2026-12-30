// Real phone alerts inside the Android app. The web push used by the browser does not work in the
// app shell, so the shell registers with Firebase Cloud Messaging and sends the token to our server.

interface PluginHandle {
  remove: () => Promise<void> | void;
}

interface PushPlugin {
  checkPermissions: () => Promise<{ receive: string }>;
  requestPermissions: () => Promise<{ receive: string }>;
  register: () => Promise<void>;
  createChannel?: (channel: {
    id: string;
    name: string;
    description?: string;
    importance: number;
    visibility?: number;
    vibration?: boolean;
  }) => Promise<void>;
  addListener: (
    event: 'registration' | 'registrationError' | 'pushNotificationReceived' | 'pushNotificationActionPerformed',
    cb: (data: never) => void,
  ) => Promise<PluginHandle>;
}

interface CapacitorGlobal {
  Plugins?: Record<string, unknown>;
  registerPlugin?: <T>(name: string) => T;
}

function pushPlugin(): PushPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  if (!cap) return null;
  try {
    const ready = cap.Plugins?.PushNotifications;
    if (ready) return ready as PushPlugin;
    return cap.registerPlugin ? cap.registerPlugin<PushPlugin>('PushNotifications') : null;
  } catch {
    return null;
  }
}

/**
 * Asks for permission, registers this phone with Firebase and hands the token to saveToken.
 * Returns a function that stops listening. Does nothing when the app was built without Firebase.
 */
export async function registerNativePush(
  saveToken: (token: string) => Promise<void>,
  openLink: (url: string) => void,
  showInApp?: (title: string, body: string) => void,
): Promise<() => void> {
  const push = pushPlugin();
  if (!push) return () => undefined;
  const handles: PluginHandle[] = [];
  try {
    handles.push(
      await push.addListener('registration', ((data: { value: string }) => {
        if (data?.value) void saveToken(data.value);
      }) as (data: never) => void),
    );
    handles.push(
      await push.addListener('registrationError', (() => undefined) as (data: never) => void),
    );
    // Android does not draw a system notification while the app is open, so show it inside the app.
    handles.push(
      await push.addListener('pushNotificationReceived', ((data: { title?: string; body?: string }) => {
        if (data?.title) showInApp?.(data.title, data.body ?? '');
      }) as (data: never) => void),
    );
    handles.push(
      await push.addListener('pushNotificationActionPerformed', ((data: {
        notification?: { data?: { url?: string } };
      }) => {
        const url = data?.notification?.data?.url;
        if (url && url.startsWith('/')) openLink(url);
      }) as (data: never) => void),
    );
    await push.createChannel?.({
      id: 'orders',
      name: 'Order alerts',
      description: 'Order updates and new order alerts',
      importance: 5,
      visibility: 1,
      vibration: true,
    });
    let status = (await push.checkPermissions()).receive;
    if (status !== 'granted') {
      status = (await push.requestPermissions()).receive;
    }
    if (status === 'granted') {
      await push.register();
    }
  } catch {
    // The app was built without push support: nothing to do.
  }
  return () => {
    for (const h of handles) void h.remove();
  };
}
