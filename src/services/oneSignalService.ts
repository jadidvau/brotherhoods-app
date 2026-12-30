import { Capacitor } from '@capacitor/core';
import type { AppRoute } from '../types';

export const ONESIGNAL_APP_ID =
  (import.meta.env.VITE_ONESIGNAL_APP_ID as string | undefined)?.trim() ||
  'b9236a01-a879-4306-a807-2efff7f720e6';

const ONESIGNAL_WEB_SDK_URL =
  'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';

const VALID_URL_TABS = new Set<AppRoute>([
  'home',
  'installments',
  'chat',
  'notices',
  'events',
  'loans',
  'polls',
  'notifications',
  'meetings',
  'admin',
  'profile',
  'ledger',
  'blood',
  'members',
  'gallery',
  'receipts',
  'directory',
  'about',
  'developer',
]);

type OneSignalWebDeferredFn = (oneSignal: OneSignalWebInstance) => void | Promise<void>;

interface OneSignalNotificationClickPayload {
  notification?: {
    additionalData?: object | null;
  };
}

interface OneSignalWebInstance {
  init: (config: {
    appId: string;
    serviceWorkerParam?: { scope: string };
    serviceWorkerPath?: string;
    allowLocalhostAsSecureOrigin?: boolean;
  }) => Promise<void>;
  login?: (externalId: string) => Promise<void>;
  logout?: () => Promise<void>;
  User?: {
    addTags?: (tags: Record<string, string>) => void | Promise<void>;
    PushSubscription?: {
      optIn?: () => Promise<void>;
      optedIn?: boolean;
    };
  };
  Notifications?: {
    permission?: boolean;
    requestPermission?: () => Promise<void>;
    addEventListener?: (
      event: 'click',
      listener: (evt: OneSignalNotificationClickPayload) => void
    ) => void;
  };
}

interface OneSignalNativeInstance {
  initialize?: (appId: string) => void;
  login?: (externalId: string) => void;
  logout?: () => void;
  User?: {
    addTags?: (tags: Record<string, string>) => void;
    pushSubscription?: {
      optIn?: () => void;
    };
  };
  Notifications?: {
    getPermissionAsync?: () => Promise<boolean>;
    requestPermission?: (fallbackToSettings?: boolean) => Promise<boolean>;
    addEventListener?: (
      event: 'click',
      listener: (evt: OneSignalNotificationClickPayload) => void
    ) => void;
  };
}

declare global {
  interface Window {
    cordova?: {
      exec?: (...args: unknown[]) => void;
    };
    OneSignal?: OneSignalNativeInstance | OneSignalWebInstance;
    OneSignalDeferred?: OneSignalWebDeferredFn[];
  }
}

let nativeInitialized = false;
let nativeInstance: OneSignalNativeInstance | null = null;
let nativeClickListenerBound = false;

let webInitialized = false;
let webScriptLoadingPromise: Promise<void> | null = null;
let webClickListenerBound = false;

let activeClickCallback: ((route: AppRoute) => void) | null = null;

function resolveRouteFromPayload(
  evt: OneSignalNotificationClickPayload | undefined
): AppRoute | null {
  try {
    const extra = evt?.notification?.additionalData as Record<string, unknown> | undefined | null;
    const rawTab = extra?.urlTab;
    if (typeof rawTab === 'string' && VALID_URL_TABS.has(rawTab as AppRoute)) {
      return rawTab as AppRoute;
    }
  } catch {
    // ignore malformed payload
  }
  return null;
}

function hasCordovaExec(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.cordova !== 'undefined' &&
    typeof window.cordova.exec === 'function'
  );
}

async function getNativeOneSignal(): Promise<OneSignalNativeInstance | null> {
  if (!Capacitor.isNativePlatform()) return null;
  if (nativeInstance) return nativeInstance;

  try {
    const existing = window.plugins?.OneSignal as unknown as OneSignalNativeInstance | undefined;
    if (existing && typeof existing.initialize === 'function') {
      nativeInstance = existing;
      return nativeInstance;
    }
  } catch {
    // ignore lookup failure
  }

  try {
    const mod = await import('onesignal-cordova-plugin');
    const candidate = (mod?.default || window.plugins?.OneSignal) as unknown as
      | OneSignalNativeInstance
      | undefined;
    if (candidate && typeof candidate.initialize === 'function') {
      nativeInstance = candidate;
      return nativeInstance;
    }
  } catch {
    // ignore import failure if Cordova bridge is absent in this environment
  }

  return null;
}

function loadWebSdkScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve();
  }
  if (webScriptLoadingPromise) return webScriptLoadingPromise;

  webScriptLoadingPromise = new Promise<void>((resolve) => {
    try {
      window.OneSignalDeferred = window.OneSignalDeferred || [];

      const existing = document.querySelector<HTMLScriptElement>(
        `script[src="${ONESIGNAL_WEB_SDK_URL}"]`
      );
      if (existing) {
        resolve();
        return;
      }

      const script = document.createElement('script');
      script.src = ONESIGNAL_WEB_SDK_URL;
      script.defer = true;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => resolve();
      document.head.appendChild(script);
    } catch {
      resolve();
    }
  });

  return webScriptLoadingPromise;
}

function enqueueWebTask(task: OneSignalWebDeferredFn): void {
  if (typeof window === 'undefined' || Capacitor.isNativePlatform()) return;
  try {
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal) => {
      try {
        await task(OneSignal);
      } catch {
        // never throw out of OneSignal deferred queue
      }
    });
  } catch {
    // ignore queue errors
  }
}

/**
 * Initializes OneSignal push SDK cleanly on both Android Native (Capacitor/Cordova)
 * and Web / iPhone Safari PWA without ever blocking or crashing app startup.
 */
export async function initOneSignal(
  onNotificationRoute?: (route: AppRoute) => void
): Promise<void> {
  if (typeof window === 'undefined') return;
  if (onNotificationRoute) {
    activeClickCallback = onNotificationRoute;
  }

  if (Capacitor.isNativePlatform()) {
    try {
      const sdk = await getNativeOneSignal();
      if (!sdk || !hasCordovaExec()) return;

      if (!nativeInitialized) {
        sdk.initialize?.(ONESIGNAL_APP_ID);
        nativeInitialized = true;
      }

      if (!nativeClickListenerBound && sdk.Notifications?.addEventListener) {
        nativeClickListenerBound = true;
        sdk.Notifications.addEventListener('click', (evt) => {
          const target = resolveRouteFromPayload(evt);
          if (target && activeClickCallback) {
            activeClickCallback(target);
          }
        });
      }
    } catch {
      // swallow native plugin errors so startup never freezes
    }
    return;
  }

  // Web & iOS Safari PWA path
  try {
    await loadWebSdkScript();
    if (!webInitialized) {
      webInitialized = true;
      enqueueWebTask(async (OneSignal) => {
        await OneSignal.init({
          appId: ONESIGNAL_APP_ID,
          serviceWorkerParam: { scope: '/brotherhoods-app/' },
          serviceWorkerPath: 'OneSignalSDKWorker.js',
          allowLocalhostAsSecureOrigin: true,
        });

        if (!webClickListenerBound && OneSignal.Notifications?.addEventListener) {
          webClickListenerBound = true;
          OneSignal.Notifications.addEventListener('click', (evt) => {
            const target = resolveRouteFromPayload(evt);
            if (target && activeClickCallback) {
              activeClickCallback(target);
            }
          });
        }
      });
    }
  } catch {
    // swallow web SDK load/init failures
  }
}

/**
 * Requests OneSignal notification permission (called from "Enable Alerts" button or first verified login).
 */
export async function requestOneSignalPermission(
  fallbackToSettings = false
): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  if (Capacitor.isNativePlatform()) {
    try {
      const sdk = await getNativeOneSignal();
      if (!sdk || !hasCordovaExec()) return false;
      if (!nativeInitialized) {
        sdk.initialize?.(ONESIGNAL_APP_ID);
        nativeInitialized = true;
      }
      if (sdk.Notifications?.getPermissionAsync) {
        const alreadyGranted = await sdk.Notifications.getPermissionAsync();
        if (alreadyGranted) {
          sdk.User?.pushSubscription?.optIn?.();
          return true;
        }
      }
      if (sdk.Notifications?.requestPermission) {
        const granted = await sdk.Notifications.requestPermission(fallbackToSettings);
        if (granted) {
          sdk.User?.pushSubscription?.optIn?.();
        }
        return Boolean(granted);
      }
      return false;
    } catch {
      return false;
    }
  }

  // Web & iOS Safari PWA
  try {
    await initOneSignal();
    return await new Promise<boolean>((resolve) => {
      const timeout = window.setTimeout(() => resolve(false), 6000);
      enqueueWebTask(async (OneSignal) => {
        try {
          if (OneSignal.Notifications?.requestPermission) {
            await OneSignal.Notifications.requestPermission();
          }
          if (OneSignal.User?.PushSubscription?.optIn) {
            await OneSignal.User.PushSubscription.optIn();
          }
          window.clearTimeout(timeout);
          resolve(
            Boolean(
              OneSignal.Notifications?.permission ||
                (typeof Notification !== 'undefined' && Notification.permission === 'granted')
            )
          );
        } catch {
          window.clearTimeout(timeout);
          resolve(false);
        }
      });
    });
  } catch {
    return false;
  }
}

/**
 * Binds verified member identity and role tags in OneSignal for targeted @mention & admin push.
 */
export async function bindOneSignalUser(user: {
  uid: string;
  role: string;
  memberId?: string | null;
}): Promise<void> {
  if (typeof window === 'undefined' || !user.uid) return;

  const tags: Record<string, string> = {
    role: String(user.role || 'member'),
    verified: 'true',
    memberId: String(user.memberId || ''),
  };

  if (Capacitor.isNativePlatform()) {
    try {
      const sdk = await getNativeOneSignal();
      if (!sdk || !hasCordovaExec()) return;
      if (!nativeInitialized) {
        sdk.initialize?.(ONESIGNAL_APP_ID);
        nativeInitialized = true;
      }
      sdk.login?.(user.uid);
      sdk.User?.addTags?.(tags);
    } catch {
      // ignore native identity binding errors
    }
    return;
  }

  // Web & iOS Safari PWA
  try {
    await initOneSignal();
    enqueueWebTask(async (OneSignal) => {
      if (OneSignal.login) {
        await OneSignal.login(user.uid);
      }
      if (OneSignal.User?.addTags) {
        await OneSignal.User.addTags(tags);
      }
    });
  } catch {
    // ignore web identity binding errors
  }
}

/**
 * Logs out the current user from OneSignal so this device stops receiving their targeted pushes.
 */
export async function logoutOneSignalUser(): Promise<void> {
  if (typeof window === 'undefined') return;

  if (Capacitor.isNativePlatform()) {
    try {
      const sdk = await getNativeOneSignal();
      if (!sdk || !hasCordovaExec() || !nativeInitialized) return;
      sdk.logout?.();
    } catch {
      // ignore native logout errors
    }
    return;
  }

  try {
    if (!webInitialized) return;
    enqueueWebTask(async (OneSignal) => {
      if (OneSignal.logout) {
        await OneSignal.logout();
      }
    });
  } catch {
    // ignore web logout errors
  }
}
