// Generates PWA icons (PNG) without image tools: rasterizes simple shapes.
// node scripts/make-icons.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}
// `sample(u, v)` → [r, g, b, a] at 2×2 points per pixel (supersampling for smooth edges)
const SS = 2;
function png(size, sample) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++)
        for (let sx = 0; sx < SS; sx++) {
          const [pr, pg, pb, pa] = sample(x * SS + sx, y * SS + sy);
          r += pr * pa; g += pg * pa; b += pb * pa; a += pa;
        }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = a ? r / a : 0;
      raw[o + 1] = a ? g / a : 0;
      raw[o + 2] = a ? b / a : 0;
      raw[o + 3] = (a / (SS * SS)) * 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// Exact Euclidean distance transform (Felzenszwalb & Huttenlocher): squared distance in samples
// from every sample to the nearest one where `on` is set.
function edt(on, n) {
  const INF = 1e20, d = new Float64Array(n * n), f = new Float64Array(n), z = new Float64Array(n + 1), v = new Int32Array(n), out = new Float64Array(n);
  const pass = () => {
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s;
      do { const p = v[k]; s = (f[q] + q * q - f[p] - p * p) / (2 * q - 2 * p); } while (s <= z[k] && --k >= 0);
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; out[q] = (q - v[k]) ** 2 + f[v[k]]; }
  };
  for (let x = 0; x < n; x++) { for (let y = 0; y < n; y++) f[y] = on[y * n + x] ? 0 : INF; pass(); for (let y = 0; y < n; y++) d[y * n + x] = out[y]; }
  for (let y = 0; y < n; y++) { for (let x = 0; x < n; x++) f[x] = d[y * n + x]; pass(); for (let x = 0; x < n; x++) d[y * n + x] = out[x]; }
  return d;
}

// The logo: the same shapes as the header and the splash (src/lib/logo.js), painted layer by layer.
import { logoLayers, toFrame } from '../src/lib/logo.js';
const LIME = [198, 255, 61]; // theme.js: lime, dark theme
const BG = [11, 11, 17]; // manifest theme_color
const GRID = [26, 30, 34];
const CENTER = [50, 52];

function sdRect(x, y, { x: rx, y: ry, w, h, r }) {
  const qx = Math.abs(x - (rx + w / 2)) - w / 2 + r;
  const qy = Math.abs(y - (ry + h / 2)) - h / 2 + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
const sdSeg = (x, y, [ax, ay], [bx, by]) => {
  const ex = bx - ax, ey = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));
  return Math.hypot(x - ax - ex * t, y - ay - ey * t);
};
function sdPoly(x, y, pts) {
  // convex polygon in either winding: inside when on the same side of every edge
  let d = Infinity, pos = 0, neg = 0;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length];
    d = Math.min(d, sdSeg(x, y, a, b));
    const c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    if (c > 0) pos++; else if (c < 0) neg++;
  });
  return pos && neg ? d : -d;
}
function sd(x, y, s) {
  [x, y] = toFrame([x, y], s.frame);
  if (s.t === 'circle') return Math.hypot(x - s.cx, y - s.cy) - s.r;
  if (s.t === 'rect') return sdRect(x, y, s);
  return sdPoly(x, y, s.pts);
}
const LAYERS = logoLayers();
const minSd = (x, y, list) => Math.min(...list.map((s) => sd(x, y, s)));
// is the point lime (true) or background (false), and its distance to the mark for the glow
function paint(x, y, layers) {
  let lime = false, dist = Infinity;
  for (const l of layers) {
    const d = minSd(x, y, l.fill);
    dist = Math.min(dist, d);
    if (l.gap && d < l.gap) lime = false;
    if (d <= 0) lime = !(l.holes.length && minSd(x, y, l.holes) <= 0);
  }
  return [lime, dist];
}

// `mark`: how much of the icon's width the 100-unit box takes (smaller for maskable / Apple,
// which crop the edges); `grid`: off for favicons, where it is only noise;
// `rounded`: transparent corners for plain icons, full square for maskable / Apple.
// The glow is measured from the lime that is really painted (after holes and gaps), so a gap where
// the absorber crosses the brick glows like any background and doesn't read as a dark shadow.
function neon(size, mark, rounded, grid = true) {
  const n = size * SS;
  const at = (i) => (i + 0.5) / n;
  const lime = new Uint8Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) lime[y * n + x] = paint(CENTER[0] + (at(x) - 0.5) * 100 / mark, CENTER[1] + (at(y) - 0.5) * 100 / mark, LAYERS)[0] ? 1 : 0;
  const dist = edt(lime, n);
  return (x, y) => {
    const u = at(x), v = at(y);
    if (rounded && !inRRect(u, v, 0, 0, 1, 1, 0.22)) return [0, 0, 0, 0];
    if (lime[y * n + x]) return [...LIME, 1];
    const g = 1 / 8;
    const onGrid = grid && Math.min(u % g, g - (u % g), v % g, g - (v % g)) < 0.004;
    const d = Math.sqrt(dist[y * n + x]) / n; // in icon widths
    return [...mix(onGrid ? GRID : BG, LIME, 0.5 * Math.exp(-d / 0.025)), 1]; // glow
  };
}

const inRRect = (x, y, x0, y0, x1, y1, r) => {
  const cx = Math.max(x0 + r, Math.min(x1 - r, x));
  const cy = Math.max(y0 + r, Math.min(y1 - r, y));
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};

const mix = (a, b, t) => a.map((c, i) => c + (b[i] - c) * t);

const out = new URL('../public/icons/', import.meta.url);
const write = (name, size, ...opt) => writeFileSync(new URL(name, out), png(size, neon(size, ...opt)));
for (const size of [128, 192, 256, 384, 512]) write(`icon-${size}x${size}.png`, size, 0.8, true);
write('icon-maskable-512x512.png', 512, 0.65, false);
for (const size of [120, 152, 167, 180]) write(`apple-icon-${size}x${size}.png`, size, 0.76, false);
for (const size of [16, 32, 96]) write(`favicon-${size}x${size}.png`, size, 1.12, true, false);
// Google Play listing icon: a full square, Play rounds the corners itself (twa/store/)
writeFileSync(new URL('../twa/store/play-icon-512.png', import.meta.url), png(512, neon(512, 0.76, false)));
console.log('icons written to public/icons');
