import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { AppRoute } from '../types';

export const ALERTS_CHANNEL_ID = 'brotherhoods_alerts';
let channelInitialized = false;
let listenerRegistered = false;
let notifIdSeq = 1000;

function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function ensureNotificationChannelAndPermission(): Promise<boolean> {
  if (isNativeAndroid()) {
    try {
      if (!channelInitialized) {
        await LocalNotifications.createChannel({
          id: ALERTS_CHANNEL_ID,
          name: "Brotherhood'S Alerts",
          description: 'Instant alerts for new notices, meetings, events, and loan requests.',
          importance: 5,
          visibility: 1,
          sound: 'default',
          vibration: true,
          lights: true,
          lightColor: '#064E3B',
        });
        channelInitialized = true;
      }
      const perm = await LocalNotifications.checkPermissions();
      if (perm.display === 'granted') return true;
      const requested = await LocalNotifications.requestPermissions();
      return requested.display === 'granted';
    } catch {
      return false;
    }
  }

  if (typeof window !== 'undefined' && typeof Notification !== 'undefined') {
    if (Notification.permission === 'granted') return true;
  }
  return false;
}

export async function initLocalNotificationTapHandler(
  onNavigate: (route: AppRoute) => void
): Promise<() => void> {
  if (!isNativeAndroid()) return () => {};
  try {
    await ensureNotificationChannelAndPermission();
    if (listenerRegistered) return () => {};
    listenerRegistered = true;

    const handle = await LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
      const target = (event.notification.extra as { route?: AppRoute } | undefined)?.route;
      if (target) {
        onNavigate(target);
      }
    });

    return () => {
      listenerRegistered = false;
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

export async function showPhoneAlert(params: {
  title: string;
  body: string;
  route: AppRoute;
}): Promise<void> {
  const title = (params.title || "Brotherhood'S").slice(0, 120);
  const body = (params.body || '').slice(0, 220);

  if (isNativeAndroid()) {
    try {
      const allowed = await ensureNotificationChannelAndPermission();
      if (!allowed) return;
      notifIdSeq = (notifIdSeq + 1) % 2_000_000;
      await LocalNotifications.schedule({
        notifications: [
          {
            id: notifIdSeq,
            title,
            body,
            channelId: ALERTS_CHANNEL_ID,
            extra: { route: params.route },
            schedule: { at: new Date(Date.now() + 250) },
          },
        ],
      });
      return;
    } catch {
      // fall through gracefully
    }
  }

  if (
    typeof window !== 'undefined' &&
    typeof Notification !== 'undefined' &&
    Notification.permission === 'granted' &&
    document.hidden
  ) {
    try {
      const n = new Notification(title, { body });
      n.onclick = () => {
        window.focus();
        n.close();
      };
    } catch {
      // ignore unsupported WebView Notification constructor
    }
  }
}
