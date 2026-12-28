export interface BubblePosition {
  side: 'left' | 'right';
  /** Normalized vertical ratio from 0.12 (near top) to 0.78 (above bottom nav) */
  yRatio: number;
}

const BUBBLE_ENABLED_KEY = 'bh_chat_bubble_enabled';
const BUBBLE_ALERTS_KEY = 'bh_chat_bubble_alerts';
const BUBBLE_POS_KEY = 'bh_chat_bubble_pos';
const LAST_SEEN_PREFIX = 'bh_chat_bubble_last_seen_';
const PREFS_EVENT = 'bh:chat-prefs-changed';

export function getChatBubbleEnabled(): boolean {
  try {
    const raw = localStorage.getItem(BUBBLE_ENABLED_KEY);
    if (raw === null) return true; // Default ON for verified members
    return raw === '1';
  } catch {
    return true;
  }
}

export function setChatBubbleEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(BUBBLE_ENABLED_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage quota/privacy mode errors
  }
  window.dispatchEvent(new Event(PREFS_EVENT));
}

export function getChatBubbleAlertsEnabled(): boolean {
  try {
    const raw = localStorage.getItem(BUBBLE_ALERTS_KEY);
    if (raw === null) return true;
    return raw === '1';
  } catch {
    return true;
  }
}

export function setChatBubbleAlertsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(BUBBLE_ALERTS_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event(PREFS_EVENT));
}

export function getChatBubblePosition(): BubblePosition {
  try {
    const raw = localStorage.getItem(BUBBLE_POS_KEY);
    if (!raw) return { side: 'right', yRatio: 0.68 };
    const parsed = JSON.parse(raw) as Partial<BubblePosition>;
    const side = parsed.side === 'left' ? 'left' : 'right';
    const yRatio =
      typeof parsed.yRatio === 'number' && Number.isFinite(parsed.yRatio)
        ? Math.max(0.14, Math.min(0.76, parsed.yRatio))
        : 0.68;
    return { side, yRatio };
  } catch {
    return { side: 'right', yRatio: 0.68 };
  }
}

export function setChatBubblePosition(pos: BubblePosition): void {
  try {
    localStorage.setItem(
      BUBBLE_POS_KEY,
      JSON.stringify({
        side: pos.side === 'left' ? 'left' : 'right',
        yRatio: Math.max(0.14, Math.min(0.76, pos.yRatio)),
      })
    );
  } catch {
    // ignore
  }
}

export function getLastSeenGroupMs(uid: string, groupId: string): number {
  try {
    const raw = localStorage.getItem(`${LAST_SEEN_PREFIX}${uid}_${groupId}`);
    const val = raw ? Number(raw) : 0;
    return Number.isFinite(val) ? val : 0;
  } catch {
    return 0;
  }
}

export function setLastSeenGroupMs(uid: string, groupId: string, tsMs: number): void {
  try {
    localStorage.setItem(`${LAST_SEEN_PREFIX}${uid}_${groupId}`, String(tsMs));
  } catch {
    // ignore
  }
}

export function subscribeChatPrefs(cb: () => void): () => void {
  window.addEventListener(PREFS_EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(PREFS_EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

/** Gentle synthesized chime using Web Audio API (no external audio asset needed). */
export function playSubtleMessageChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.close();
      return;
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.19);
    window.setTimeout(() => void ctx.close(), 300);
  } catch {
    // ignore blocked autoplay
  }
}

export function triggerSubtleVibrate(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(35);
    }
  } catch {
    // ignore unsupported vibration API
  }
}
