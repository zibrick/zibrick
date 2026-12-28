// Vibration feedback: the phone (navigator.vibrate: Android browsers; iPhone browsers have none)
// and, for the strong events, a gamepad's rumble (Chrome, Edge). One switch for both: ⋮ → "Vibration".
import { rumbleVirtual } from './gamepads.js';

const KEY = 'webnxt.haptics';

const PATTERNS = {
  tap: 10, // a finger on the joystick
  edge: 8, // the joystick reached full speed
  press: 15, // a button
  long: [30, 40, 30], // a long press
  stop: 40, // Stop
  warn: [80, 60, 80], // stuck, rolled over
  connect: [20, 40, 20],
  lost: [120, 60, 120], // the connection dropped
  tick: 12, // countdown, the last seconds of a round
  go: 60, // the round starts
  over: [200, 80, 200], // the round is over
  success: [30, 60, 30],
};
// these shake the gamepad too: what the driver must notice without looking at the screen
const RUMBLE = { stop: 150, warn: 300, lost: 400, go: 200, over: 500 };

// desktop Chrome has navigator.vibrate too, but nothing to shake: count only phones and tablets
export const phoneVibrates =
  typeof navigator !== 'undefined' &&
  typeof navigator.vibrate === 'function' &&
  (navigator.userAgentData?.mobile || /Android|Mobi/i.test(navigator.userAgent ?? ''));

let enabled = true;
try {
  enabled = localStorage.getItem(KEY) !== 'false';
} catch {}

export const hapticsOn = () => enabled;
export function setHaptics(on) {
  enabled = !!on;
  try {
    localStorage.setItem(KEY, String(enabled));
  } catch {}
}

function rumble(ms) {
  rumbleVirtual(ms);
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
  for (const pad of navigator.getGamepads()) {
    pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: 0.8, weakMagnitude: 0.5 })?.catch?.(() => {});
  }
}

/** Vibrate for an event: tap, edge, press, long, stop, warn, connect, lost, tick, go, over, success. */
export function haptic(kind) {
  if (!enabled) return;
  const p = PATTERNS[kind];
  if (p == null) return;
  try {
    if (phoneVibrates) navigator.vibrate(p);
  } catch {}
  if (RUMBLE[kind]) rumble(RUMBLE[kind]);
}
