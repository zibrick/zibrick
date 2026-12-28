// The gamepads the app reads: the browser's list, with a DualSense connected over WebHID
// (stores/dualsense.js) put in place of the browser's own entry for it. Over Bluetooth the pad stops
// sending the report the system reads once the app talks to it, so its buttons come from WebHID.
import { isDualSenseId } from './dualsense.js';

let virtual = null; // { id, index, mapping, axes, buttons, connected, timestamp }

/** The DualSense read over WebHID, or null when there is none. */
export function setVirtualPad(pad) {
  virtual = pad;
}

export function virtualPad() {
  return virtual;
}

let rumbleHook = null;
/** Who rumbles the DualSense (lib/haptics.js asks here before the Gamepad API). */
export function setRumble(fn) {
  rumbleHook = fn;
}
export const rumbleVirtual = (ms) => (rumbleHook ? (rumbleHook(ms), true) : false);

/** Connected gamepads, the WebHID DualSense first. */
export function getPads() {
  const list = typeof navigator !== 'undefined' ? [...(navigator.getGamepads?.() ?? [])].filter((p) => p && p.connected) : [];
  if (!virtual) return list;
  const native = list.find((p) => isDualSenseId(p.id));
  return [{ ...virtual, index: native?.index ?? virtual.index }, ...list.filter((p) => p !== native)];
}
