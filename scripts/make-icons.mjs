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

const AMBER = [227, 160, 0];
const DARK = [38, 41, 43];
const WHITE = [255, 255, 255];
const inRRect = (x, y, x0, y0, x1, y1, r) => {
  const cx = Math.max(x0 + r, Math.min(x1 - r, x));
  const cy = Math.max(y0 + r, Math.min(y1 - r, y));
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
const inCircle = (x, y, cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;

// robot head; `pad` shrinks the drawing for the maskable safe zone
function robot(pad, roundedBg) {
  const s = (v) => pad + v * (1 - 2 * pad);
  return (u, v) => {
    if (roundedBg ? !inRRect(u, v, 0, 0, 1, 1, 0.22) : false) return [0, 0, 0, 0];
    let c = AMBER;
    if (inCircle(u, v, s(0.5), s(0.14), 0.035 * (1 - 2 * pad) * 1.6) || (Math.abs(u - s(0.5)) < 0.012 && v > s(0.16) && v < s(0.27))) c = DARK; // antenna
    if (inRRect(u, v, s(0.2), s(0.27), s(0.8), s(0.78), 0.09)) c = DARK; // head
    if (inRRect(u, v, s(0.12), s(0.42), s(0.2), s(0.62), 0.03) || inRRect(u, v, s(0.8), s(0.42), s(0.88), s(0.62), 0.03)) c = DARK; // ears
    if (inCircle(u, v, s(0.37), s(0.47), 0.075 * (1 - 2 * pad)) || inCircle(u, v, s(0.63), s(0.47), 0.075 * (1 - 2 * pad))) c = WHITE; // eyes
    if (inCircle(u, v, s(0.37), s(0.47), 0.035 * (1 - 2 * pad)) || inCircle(u, v, s(0.63), s(0.47), 0.035 * (1 - 2 * pad))) c = AMBER;
    if (inRRect(u, v, s(0.34), s(0.63), s(0.66), s(0.69), 0.02)) c = AMBER; // mouth
    return [...c, 1];
  };
}

const out = new URL('../public/icons/', import.meta.url);
const write = (name, size, draw) => writeFileSync(new URL(name, out), png(size, draw));
for (const size of [128, 192, 256, 384, 512]) write(`icon-${size}x${size}.png`, size, robot(0.06, true));
write('icon-maskable-512x512.png', 512, robot(0.16, false));
for (const size of [120, 152, 167, 180]) write(`apple-icon-${size}x${size}.png`, size, robot(0.1, false));
for (const size of [16, 32, 96]) write(`favicon-${size}x${size}.png`, size, robot(0.02, true));
console.log('icons written to public/icons');
