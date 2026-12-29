import { getChatBubbleAlertsEnabled } from './chatPreferences';

let sharedAudioCtx: AudioContext | null = null;
let lastChimeAtMs = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Plays an original, crisp iPhone-style two-tone crystal chime synthesized via Web Audio API.
 * Uses pure sine + gentle triangle harmonics with a fast attack and glassy decay.
 *
 * @param forcePlay When true (e.g., "Test Sound" button), ignores the mute preference.
 */
export function playCrystalChime(forcePlay = false): void {
  if (typeof window === 'undefined') return;
  if (!forcePlay && !getChatBubbleAlertsEnabled()) return;

  const nowMs = Date.now();
  if (!forcePlay && nowMs - lastChimeAtMs < 650) return;
  lastChimeAtMs = nowMs;

  const ctx = getAudioContext();
  if (!ctx) return;

  const trigger = () => {
    try {
      const t0 = ctx.currentTime + 0.01;

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, t0);
      master.gain.exponentialRampToValueAtTime(0.22, t0 + 0.012);
      master.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.92);
      master.connect(ctx.destination);

      // Helper to voice a single glassy bell note
      const playTone = (
        freq: number,
        startOffset: number,
        duration: number,
        peakGain: number,
        overtoneRatio = 2.0,
        overtoneGain = 0.25
      ) => {
        const start = t0 + startOffset;
        const end = start + duration;

        const fundamental = ctx.createOscillator();
        const fundEnv = ctx.createGain();
        fundamental.type = 'sine';
        fundamental.frequency.setValueAtTime(freq, start);
        fundEnv.gain.setValueAtTime(0.0001, start);
        fundEnv.gain.exponentialRampToValueAtTime(peakGain, start + 0.008);
        fundEnv.gain.exponentialRampToValueAtTime(0.0001, end);
        fundamental.connect(fundEnv);
        fundEnv.connect(master);
        fundamental.start(start);
        fundamental.stop(end + 0.02);

        // Soft crystalline triangle harmonic
        const harmonic = ctx.createOscillator();
        const harmEnv = ctx.createGain();
        harmonic.type = 'triangle';
        harmonic.frequency.setValueAtTime(freq * overtoneRatio, start);
        harmEnv.gain.setValueAtTime(0.0001, start);
        harmEnv.gain.exponentialRampToValueAtTime(peakGain * overtoneGain, start + 0.006);
        harmEnv.gain.exponentialRampToValueAtTime(0.0001, start + duration * 0.55);
        harmonic.connect(harmEnv);
        harmEnv.connect(master);
        harmonic.start(start);
        harmonic.stop(end + 0.02);
      };

      // Note 1: bright crystal ping (E6 ~ 1318.5 Hz)
      playTone(1318.51, 0, 0.42, 0.65, 2.0, 0.22);
      // Note 2: clean resolving harmonic (B6 ~ 1975.5 Hz)
      playTone(1975.53, 0.085, 0.72, 0.52, 2.0, 0.16);
      // Subtle shimmer (E7 ~ 2637 Hz)
      playTone(2637.02, 0.11, 0.5, 0.14, 1.5, 0.08);
    } catch {
      // ignore autoplay / audio errors gracefully
    }
  };

  if (ctx.state === 'suspended') {
    void ctx.resume().then(trigger).catch(() => {});
  } else {
    trigger();
  }
}
