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
function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      // 4x supersampling for smooth edges
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < 2; sy++)
        for (let sx = 0; sx < 2; sx++) {
          const [pr, pg, pb, pa] = pixel((x + (sx + 0.5) / 2) / size, (y + (sy + 0.5) / 2) / size);
          r += pr * pa; g += pg * pa; b += pb * pa; a += pa;
        }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = a ? r / a : 0;
      raw[o + 1] = a ? g / a : 0;
      raw[o + 2] = a ? b / a : 0;
      raw[o + 3] = (a / 4) * 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// The logo (chosen 2026-12-05, "5C"): a lightning bolt built from bricks, studs on the top one.
// The same shapes are the inline SVG in the app header (MainLayout.vue) and on the site
// (_templates/page.html); coordinates are in that SVG's 0..100 box.
const LIME = [198, 255, 61]; // theme.js: lime, dark theme
const BG = [11, 11, 17]; // manifest theme_color
const GRID = [26, 30, 34];
const RECTS = [
  [26, 13, 10, 6, 1.5], [44, 13, 10, 6, 1.5], // studs
  [20, 19, 46, 13, 2], [42, 35, 38, 13, 2], [22, 51, 38, 13, 2],
];
const TIP = [[34, 67], [62, 67], [36, 90]];
const CENTER = [50, 51.5];

function sdRect(x, y, [rx, ry, w, h, r]) {
  const qx = Math.abs(x - (rx + w / 2)) - w / 2 + r;
  const qy = Math.abs(y - (ry + h / 2)) - h / 2 + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
function sdTri(x, y, pts) {
  let d = Infinity, sign = 1;
  for (let i = 0; i < 3; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % 3];
    const ex = bx - ax, ey = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));
    d = Math.min(d, Math.hypot(x - ax - ex * t, y - ay - ey * t));
    if (ex * (y - ay) - ey * (x - ax) < 0) sign = -1; // outside an edge (clockwise in screen space)
  }
  return sign < 0 ? d : -d;
}
// signed distance to the logo in its 0..100 box (negative inside)
const markDist = (x, y) => Math.min(...RECTS.map((r) => sdRect(x, y, r)), sdTri(x, y, TIP));

// `mark`: how much of the icon's width the 100-unit box takes (smaller for maskable / Apple,
// which crop the edges); `grid`: off for favicons, where it is only noise;
// `rounded`: transparent corners for plain icons, full square for maskable / Apple
function neon(mark, rounded, grid = true) {
  return (u, v) => {
    if (rounded && !inRRect(u, v, 0, 0, 1, 1, 0.22)) return [0, 0, 0, 0];
    const g = 1 / 8;
    const onGrid = grid && Math.min(u % g, g - (u % g), v % g, g - (v % g)) < 0.004;
    let c = onGrid ? GRID : BG;
    const d = markDist(CENTER[0] + (u - 0.5) * 100 / mark, CENTER[1] + (v - 0.5) * 100 / mark) * mark / 100;
    if (d <= 0) return [...LIME, 1];
    c = mix(c, LIME, 0.5 * Math.exp(-d / 0.025)); // glow
    return [...c, 1];
  };
}

const inRRect = (x, y, x0, y0, x1, y1, r) => {
  const cx = Math.max(x0 + r, Math.min(x1 - r, x));
  const cy = Math.max(y0 + r, Math.min(y1 - r, y));
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};

const mix = (a, b, t) => a.map((c, i) => c + (b[i] - c) * t);

const out = new URL('../public/icons/', import.meta.url);
const write = (name, size, draw) => writeFileSync(new URL(name, out), png(size, draw));
for (const size of [128, 192, 256, 384, 512]) write(`icon-${size}x${size}.png`, size, neon(0.74, true));
write('icon-maskable-512x512.png', 512, neon(0.6, false));
for (const size of [120, 152, 167, 180]) write(`apple-icon-${size}x${size}.png`, size, neon(0.7, false));
for (const size of [16, 32, 96]) write(`favicon-${size}x${size}.png`, size, neon(1.04, true, false));
console.log('icons written to public/icons');
