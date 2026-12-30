import { Capacitor, registerPlugin } from '@capacitor/core';
import { requestOneSignalPermission } from '../services/oneSignalService';

interface SystemSettingsBridge {
  getPermissionStatus(): Promise<{
    notificationsEnabled: boolean;
    overlayGranted: boolean;
    canInstallPackages: boolean;
  }>;
  openNotificationSettings(): Promise<void>;
  openOverlaySettings(): Promise<void>;
}

const SystemSettings = registerPlugin<SystemSettingsBridge>('ApkInstaller');

export function isAndroidNative(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    nav.standalone === true ||
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches)
  );
}

export function isIOSDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent.toLowerCase();
  const isClassicIOS = /iphone|ipad|ipod/.test(ua);
  const isIPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return isClassicIOS || isIPadOS;
}

export function isIOSWeb(): boolean {
  return !Capacitor.isNativePlatform() && isIOSDevice();
}

export function getWebNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestAlertPermission(): Promise<'granted' | 'denied' | 'default' | 'native_settings' | 'unsupported'> {
  if (isAndroidNative()) {
    try {
      const osGranted = await requestOneSignalPermission(false);
      if (osGranted) return 'granted';
    } catch {
      // fall through to native settings check
    }
    if (Capacitor.isPluginAvailable('ApkInstaller')) {
      try {
        const status = await SystemSettings.getPermissionStatus();
        if (status.notificationsEnabled) return 'granted';
        await SystemSettings.openNotificationSettings();
        return 'native_settings';
      } catch {
        return 'unsupported';
      }
    }
    return 'unsupported';
  }

  // Web & iPhone Safari PWA: ask via OneSignal v16 and fall back to browser Notification API
  try {
    const osGranted = await requestOneSignalPermission(false);
    if (osGranted) return 'granted';
  } catch {
    // fall through to native Notification prompt
  }

  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export async function openAndroidOverlaySettings(): Promise<boolean> {
  if (isAndroidNative() && Capacitor.isPluginAvailable('ApkInstaller')) {
    try {
      await SystemSettings.openOverlaySettings();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function openAndroidNotificationSettings(): Promise<boolean> {
  if (isAndroidNative() && Capacitor.isPluginAvailable('ApkInstaller')) {
    try {
      await SystemSettings.openNotificationSettings();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
