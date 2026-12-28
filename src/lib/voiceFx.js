// "Another voice" for recorded sounds: pitch, speed, a robot buzz and an echo, worked out on the
// samples themselves (plain JS, so the same voice plays on the phone and goes into a brick file).
//
// pitch  semitones −12..12: resample (pitch and speed together), then stretch back by overlap-add
// speed  0.5..2: how fast the sound goes, without changing the pitch
// robot  0..1: ring modulation by a low tone (the classic robot buzz)
// echo   0..1: repeats after 0.18 s, each one quieter

export const VOICE_LIMITS = { pitch: [-12, 12], speed: [0.5, 2], robot: [0, 1], echo: [0, 1] };
export const PLAIN_VOICE = { pitch: 0, speed: 1, robot: 0, echo: 0 };

/** Ready-made voices for the youngest: the tile shows their icons. */
export const VOICE_PRESETS = {
  plain: { icon: 'face', ...PLAIN_VOICE },
  chipmunk: { icon: 'pets', pitch: 7, speed: 1.15, robot: 0, echo: 0 },
  monster: { icon: 'sentiment_very_dissatisfied', pitch: -7, speed: 0.9, robot: 0, echo: 0.15 },
  robot: { icon: 'smart_toy', pitch: -2, speed: 1, robot: 1, echo: 0 },
  echo: { icon: 'landscape', pitch: 0, speed: 1, robot: 0, echo: 0.6 },
  alien: { icon: 'rocket_launch', pitch: 4, speed: 1, robot: 0.5, echo: 0.3 },
};

const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));

/** A voice from anything (a file, a link): known keys, numbers in range; null = the plain voice. */
export function normVoice(v) {
  if (!v || typeof v !== 'object') return null;
  const out = {};
  for (const [k, lim] of Object.entries(VOICE_LIMITS)) {
    const n = Number(v[k]);
    out[k] = Number.isFinite(n) ? Math.round(clamp(n, lim) * 100) / 100 : PLAIN_VOICE[k];
  }
  return isPlain(out) ? null : out;
}

export const isPlain = (v) => !v || Object.keys(PLAIN_VOICE).every((k) => (v[k] ?? PLAIN_VOICE[k]) === PLAIN_VOICE[k]);

/** Which preset this voice is (null = tuned by hand). */
export function presetOf(v) {
  const n = normVoice(v) ?? PLAIN_VOICE;
  for (const [id, p] of Object.entries(VOICE_PRESETS)) {
    if (Object.keys(PLAIN_VOICE).every((k) => p[k] === n[k])) return id;
  }
  return null;
}

/** Linear resampling: `factor` > 1 makes the sound shorter and higher. */
export function resample(x, factor) {
  const n = Math.max(1, Math.floor(x.length / factor));
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * factor;
    const j = Math.floor(p);
    const f = p - j;
    y[i] = (x[j] ?? 0) * (1 - f) + (x[j + 1] ?? x[j] ?? 0) * f;
  }
  return y;
}

/** Time stretch by overlap-add of Hann windows: `ratio` > 1 makes it longer, the pitch stays. */
export function stretch(x, ratio, rate) {
  if (Math.abs(ratio - 1) < 1e-3) return x;
  const size = Math.max(64, Math.round(rate * 0.04)); // 40 ms grains
  const hop = size >> 2; // output hop: 4 grains overlap
  const n = Math.round(x.length * ratio);
  const y = new Float32Array(n);
  const norm = new Float32Array(n);
  const win = new Float32Array(size);
  for (let i = 0; i < size; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  for (let out = 0; out < n; out += hop) {
    const from = Math.round(out / ratio);
    for (let i = 0; i < size && out + i < n; i++) {
      const s = x[from + i] ?? 0;
      y[out + i] += s * win[i];
      norm[out + i] += win[i];
    }
  }
  for (let i = 0; i < n; i++) if (norm[i] > 1e-3) y[i] /= norm[i];
  return y;
}

/** The recorded samples (mono, −1..1) said in another voice. Returns new samples, same rate. */
export function applyVoice(samples, rate, voice) {
  const v = normVoice(voice);
  if (!v) return samples;
  let x = samples;
  const pitch = 2 ** (v.pitch / 12);
  if (pitch !== 1) x = resample(x, pitch); // higher and faster
  x = stretch(x, pitch / v.speed, rate); // back to the speed asked for
  if (v.robot > 0) {
    const w = (2 * Math.PI * 55) / rate;
    const y = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) y[i] = x[i] * (1 - v.robot + v.robot * Math.sin(w * i));
    x = y;
  }
  if (v.echo > 0) {
    const d = Math.round(rate * 0.18);
    const fb = 0.25 + 0.45 * v.echo;
    const tail = Math.round(d * 4 * v.echo);
    const y = new Float32Array(x.length + tail);
    y.set(x);
    for (let i = d; i < y.length; i++) y[i] += y[i - d] * fb;
    x = y;
  }
  // never clip: scale down if the echo or the buzz went over 1
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  if (peak > 0.99) for (let i = 0; i < x.length; i++) x[i] *= 0.99 / peak;
  return x;
}
