// The PlayStation 5 DualSense over WebHID: its light bar, player lights, rumble and the resistance
// of its L2 / R2 triggers, and its buttons and sticks read straight from its reports (lib/gamepads.js
// puts them in the gamepad list: over Bluetooth, once the app talks to the pad it sends a report
// the system's gamepad driver does not read).
//
// Facts (no code taken): the Linux driver hid-playstation (report layout, flags, CRC over Bluetooth),
// Nielk1's notes on the trigger effects, BlissCA/lego-blockly (which reports to send and when).
import { crc32 } from './zip.js';

export const DUALSENSE = { vendorId: 0x054c, products: [0x0ce6, 0x0df2] }; // DualSense, DualSense Edge
export const HID_FILTERS = DUALSENSE.products.map((productId) => ({ vendorId: DUALSENSE.vendorId, productId }));

/** Is this Gamepad API id a DualSense? ("DualSense Wireless Controller …" or "… Vendor: 054c Product: 0ce6") */
export const isDualSenseId = (id = '') => /dualsense/i.test(id) || /054c/i.test(id) && /0ce6|0df2/i.test(id);

// the 5 small lights under the touchpad for robots 1–4
export const PLAYER_LIGHTS = [0b00100, 0b01010, 0b10101, 0b11011];

/** Resistance from a point of the travel (0–9) on, strength 1–8; 0 = no effect. 11 bytes. */
export function triggerResistance(start = 0, strength = 0) {
  const out = new Uint8Array(11);
  out[0] = 0x05; // off
  const s = Math.max(0, Math.min(8, Math.round(strength)));
  if (!s) return out;
  let zones = 0;
  let force = 0;
  for (let i = Math.max(0, Math.min(9, Math.round(start))); i < 10; i++) {
    zones |= 1 << i;
    force += (s - 1) * 2 ** (3 * i);
  }
  out[0] = 0x21;
  out[1] = zones & 0xff;
  out[2] = zones >> 8;
  for (let k = 0; k < 4; k++) out[3 + k] = Math.floor(force / 2 ** (8 * k)) & 0xff;
  return out;
}

/**
 * The 47 bytes common to USB and Bluetooth output reports.
 * o: { rumble: [left 0–255, right 0–255], light: [r, g, b], player: bits, l2, r2: 11-byte effects }
 */
export function outputCommon(o) {
  const c = new Uint8Array(47);
  if (o.rumble) {
    c[0] |= 0x03; // rumble, the compatible way
    c[2] = o.rumble[1] & 0xff; // right (small) motor
    c[3] = o.rumble[0] & 0xff; // left (big) motor
  }
  if (o.r2) (c[0] |= 0x04), c.set(o.r2, 10);
  if (o.l2) (c[0] |= 0x08), c.set(o.l2, 21);
  if (o.light) {
    c[1] |= 0x04;
    c.set(o.light.map((v) => Math.max(0, Math.min(255, Math.round(v)))), 44);
  }
  if (o.player != null) (c[1] |= 0x10), (c[43] = o.player);
  if (o.takeLights) (c[38] |= 0x02), (c[41] = 0x02); // the pad stops its own Bluetooth light show
  return c;
}

/** The report to send: USB 0x02; Bluetooth 0x31 with a sequence number and a CRC-32 at the end. */
export function outputReport(common, bluetooth, seq = 0) {
  if (!bluetooth) {
    const data = new Uint8Array(47);
    data.set(common);
    return { id: 0x02, data };
  }
  const data = new Uint8Array(77);
  data[0] = (seq & 0x0f) << 4;
  data[1] = 0x10;
  data.set(common, 2);
  const crc = crc32(Uint8Array.from([0xa2, 0x31, ...data.subarray(0, 73)]));
  new DataView(data.buffer).setUint32(73, crc, true);
  return { id: 0x31, data };
}

const HAT = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]]; // x right, y down

/**
 * An input report → the pad in the Gamepad API's standard layout: { axes[4], buttons[18] as { pressed, value } }
 * and the battery (%) when the report has it. null for a report that is not about the pad.
 */
export function parseInput(id, data, bluetooth) {
  let sticks, l2, r2, b, battery = null;
  if (bluetooth && id === 0x01) {
    if (data.length < 9) return null;
    sticks = data.subarray(0, 4);
    b = data.subarray(4, 7);
    l2 = data[7];
    r2 = data[8];
  } else {
    const d = bluetooth && id === 0x31 ? data.subarray(1) : !bluetooth && id === 0x01 ? data : null;
    if (!d || d.length < 53) return null;
    sticks = d.subarray(0, 4);
    l2 = d[4];
    r2 = d[5];
    b = d.subarray(7, 10);
    const state = d[52] >> 4;
    battery = state === 2 ? 100 : Math.min(100, (d[52] & 0x0f) * 10 + 5);
  }
  const [hx, hy] = HAT[b[0] & 0x0f] ?? [0, 0];
  const on = [
    b[0] & 0x20, b[0] & 0x40, b[0] & 0x10, b[0] & 0x80, // cross, circle, square, triangle
    b[1] & 0x01, b[1] & 0x02, l2 > 10, r2 > 10, // L1, R1, L2, R2
    b[1] & 0x10, b[1] & 0x20, b[1] & 0x40, b[1] & 0x80, // create, options, L3, R3
    hy < 0, hy > 0, hx < 0, hx > 0, // d-pad
    b[2] & 0x01, b[2] & 0x02, // PS, touchpad
  ];
  const buttons = on.map((p, i) => ({ pressed: !!p, touched: !!p, value: i === 6 ? l2 / 255 : i === 7 ? r2 / 255 : p ? 1 : 0 }));
  const axis = (v) => Math.max(-1, Math.min(1, (v - 128) / 127.5));
  return { axes: [...sticks].map(axis), buttons, battery };
}
