// LEGO sound files: .rso on the NXT and .rsf on the EV3 share one format. An 8-byte header (all
// big-endian): format 0x0100 (plain 8-bit samples), data length, sample rate, play mode 0; then
// unsigned 8-bit samples, 128 = silence.

import { resample } from './voiceFx.js';

export const BRICK_RATE = 8000;
/** The NXT keeps sound files small: its flash has room for ~64 KB of them (8 s at 8 kHz). */
export const BRICK_SOUND_MAX = 64000;

/** Samples (mono, −1..1, any rate) → the bytes of a .rso / .rsf file at 8 kHz. */
export function encodeBrickSound(samples, rate, max = BRICK_SOUND_MAX) {
  const x = rate === BRICK_RATE ? samples : resample(lowPass(samples, rate), rate / BRICK_RATE);
  const n = Math.min(x.length, max);
  const out = new Uint8Array(8 + n);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, 0x0100);
  dv.setUint16(2, n);
  dv.setUint16(4, BRICK_RATE);
  dv.setUint16(6, 0);
  for (let i = 0; i < n; i++) out[8 + i] = Math.max(0, Math.min(255, Math.round(128 + x[i] * 127)));
  return out;
}

/** The bytes of a .rso / .rsf file → { rate, samples (−1..1) }. */
export function decodeBrickSound(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 8 || dv.getUint16(0) !== 0x0100) throw new Error('not a LEGO sound file');
  const n = Math.min(dv.getUint16(2), bytes.length - 8);
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) samples[i] = (bytes[8 + i] - 128) / 127;
  return { rate: dv.getUint16(4), samples };
}

// a simple moving average before going down to 8 kHz, so high sounds don't turn into hiss
function lowPass(x, rate) {
  const k = Math.max(1, Math.round(rate / BRICK_RATE));
  if (k === 1) return x;
  const y = new Float32Array(x.length);
  let sum = 0;
  for (let i = 0; i < x.length; i++) {
    sum += x[i];
    if (i >= k) sum -= x[i - k];
    y[i] = sum / Math.min(i + 1, k);
  }
  return y;
}
