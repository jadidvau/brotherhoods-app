import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { AppRoute } from '../types';

export const ALERTS_CHANNEL_ID = 'brotherhoods_alerts';
export const MENTIONS_CHANNEL_ID = 'brotherhoods_mentions_v2';

let channelsInitialized = false;
let listenerRegistered = false;
let notifIdSeq = 1000;

function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function ensureNotificationChannelAndPermission(): Promise<boolean> {
  if (isNativeAndroid()) {
    try {
      if (!channelsInitialized) {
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

        // High-priority @mention channel with custom crystal_chime.wav sound (graceful fallback to default)
        try {
          await LocalNotifications.createChannel({
            id: MENTIONS_CHANNEL_ID,
            name: "Brotherhood'S Mentions",
            description: 'High-priority alerts when someone @mentions you or @everyone in Group Chat.',
            importance: 5,
            visibility: 1,
            sound: 'crystal_chime',
            vibration: true,
            lights: true,
            lightColor: '#D4AF37',
          });
        } catch {
          await LocalNotifications.createChannel({
            id: MENTIONS_CHANNEL_ID,
            name: "Brotherhood'S Mentions",
            description: 'High-priority alerts when someone @mentions you or @everyone in Group Chat.',
            importance: 5,
            visibility: 1,
            sound: 'default',
            vibration: true,
            lights: true,
            lightColor: '#D4AF37',
          });
        }

        channelsInitialized = true;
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
  channelId?: string;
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
            channelId: params.channelId || ALERTS_CHANNEL_ID,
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

export async function showMentionAlert(params: {
  senderName: string;
  preview: string;
  lang: 'en' | 'bn';
}): Promise<void> {
  const sender = params.senderName || (params.lang === 'bn' ? 'একজন সদস্য' : 'A member');
  const title =
    params.lang === 'bn'
      ? `${sender} আপনাকে মেনশন করেছেন`
      : `${sender} mentioned you`;
  await showPhoneAlert({
    title,
    body: params.preview || (params.lang === 'bn' ? 'গ্রুপ চ্যাটে নতুন মেনশন' : 'New mention in Group Chat'),
    route: 'chat',
    channelId: MENTIONS_CHANNEL_ID,
  });
}
