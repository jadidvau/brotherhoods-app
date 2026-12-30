import type { AppRoute } from '../types';

export interface SendPushNotificationParams {
  title: string;
  body: string;
  targetUids?: string[];
  targetAll?: boolean;
  targetAdmins?: boolean;
  urlTab?: AppRoute | string;
}

/**
 * Fire-and-forget push relay trigger.
 * Reads the relay URL from VITE_PUSH_RELAY_URL (never embeds a OneSignal REST API key on client).
 * Silently no-ops if unconfigured or unreachable so sending messages/notices never fails or stalls.
 */
export function sendPushNotification(params: SendPushNotificationParams): void {
  try {
    const relayUrl = (import.meta.env.VITE_PUSH_RELAY_URL as string | undefined)?.trim();
    if (!relayUrl) return;

    const title = String(params.title || "Brotherhood'S").trim().slice(0, 120);
    const body = String(params.body || '').trim().slice(0, 240);
    if (!title && !body) return;

    const payload: {
      title: string;
      body: string;
      targetUids?: string[];
      targetAll?: boolean;
      targetAdmins?: boolean;
      urlTab?: string;
    } = {
      title,
      body,
    };

    if (params.targetAll) {
      payload.targetAll = true;
    }
    if (params.targetAdmins) {
      payload.targetAdmins = true;
    }
    if (Array.isArray(params.targetUids) && params.targetUids.length > 0) {
      const cleanUids = Array.from(
        new Set(params.targetUids.map((u) => String(u || '').trim()).filter(Boolean))
      );
      if (cleanUids.length > 0) {
        payload.targetUids = cleanUids;
      }
    }
    if (params.urlTab) {
      payload.urlTab = String(params.urlTab);
    }

    // Abort/skip if no audience is specified
    if (!payload.targetAll && !payload.targetAdmins && !payload.targetUids?.length) {
      return;
    }

    void fetch(relayUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {
      // Fire-and-forget: never surface relay errors to end user actions
    });
  } catch {
    // Ignore synchronous errors cleanly
  }
}
