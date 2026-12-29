import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

interface ChatHeadNativePlugin {
  canDrawOverlays(): Promise<{ granted: boolean }>;
  requestOverlayPermission(): Promise<void>;
  showChatHead(options: { unreadCount: number }): Promise<{ shown: boolean; reason?: string }>;
  hideChatHead(): Promise<void>;
  updateBadge(options: { unreadCount: number }): Promise<void>;
  consumeOpenTab(): Promise<{ tab: string | null }>;
  addListener(
    eventName: 'openTab',
    listenerFunc: (event: { tab: string }) => void
  ): Promise<PluginListenerHandle>;
}

const NativeChatHead = registerPlugin<ChatHeadNativePlugin>('ChatHead');

function isNativeChatHeadAvailable(): boolean {
  return (
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === 'android' &&
    Capacitor.isPluginAvailable('ChatHead')
  );
}

export async function canDrawOverlays(): Promise<boolean> {
  if (!isNativeChatHeadAvailable()) return false;
  try {
    const res = await NativeChatHead.canDrawOverlays();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function requestOverlayPermission(): Promise<boolean> {
  if (!isNativeChatHeadAvailable()) return false;
  try {
    await NativeChatHead.requestOverlayPermission();
    return true;
  } catch {
    return false;
  }
}

export async function showChatHead(options: { unreadCount: number }): Promise<boolean> {
  if (!isNativeChatHeadAvailable()) return false;
  try {
    const res = await NativeChatHead.showChatHead({
      unreadCount: Math.max(0, Math.floor(options.unreadCount || 0)),
    });
    return Boolean(res?.shown);
  } catch {
    return false;
  }
}

export async function hideChatHead(): Promise<void> {
  if (!isNativeChatHeadAvailable()) return;
  try {
    await NativeChatHead.hideChatHead();
  } catch {
    // ignore
  }
}

export async function updateBadge(options: { unreadCount: number }): Promise<void> {
  if (!isNativeChatHeadAvailable()) return;
  try {
    await NativeChatHead.updateBadge({
      unreadCount: Math.max(0, Math.floor(options.unreadCount || 0)),
    });
  } catch {
    // ignore
  }
}

export async function consumeOpenTab(): Promise<string | null> {
  if (!isNativeChatHeadAvailable()) return null;
  try {
    const res = await NativeChatHead.consumeOpenTab();
    return typeof res?.tab === 'string' && res.tab.trim() ? res.tab.trim() : null;
  } catch {
    return null;
  }
}

export async function addOpenTabListener(
  cb: (tab: string) => void
): Promise<() => void> {
  if (!isNativeChatHeadAvailable()) return () => {};
  try {
    const handle = await NativeChatHead.addListener('openTab', (event) => {
      if (event?.tab) cb(event.tab);
    });
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

export const chatHead = {
  canDrawOverlays,
  requestOverlayPermission,
  showChatHead,
  hideChatHead,
  updateBadge,
  consumeOpenTab,
  addOpenTabListener,
};
