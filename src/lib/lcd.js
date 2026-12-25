// A small monochrome screen in memory: the NXT's 100 × 64 LCD (or any size), with dots, lines,
// circles, text in a 5 × 7 font and the built-in pictures. Used by the simulated NXT (its screen
// is read like the real one), by "NXT screen" on the Brick tab, and to draw pictures on a brick
// that has no drawing commands of its own while a program runs in the app.
//
// The NXT keeps its screen as 8 rows ("pages") of 100 bytes; each byte is a column of 8 dots,
// bit 0 at the top (display module, offset 119: lib/nxt.js getScreen).

// 5 × 7 font, ASCII: 5 columns per letter, bit 0 at the top. Lower case is drawn as upper case.
const FONT = {
  ' ': [0, 0, 0, 0, 0], '!': [0, 0, 0x5f, 0, 0], '-': [8, 8, 8, 8, 8], '.': [0, 0x60, 0x60, 0, 0], ':': [0, 0x36, 0x36, 0, 0],
  '?': [2, 1, 0x51, 9, 6], '%': [0x23, 0x13, 8, 0x64, 0x62], '+': [8, 8, 0x3e, 8, 8], '/': [0x20, 0x10, 8, 4, 2], '<': [8, 0x14, 0x22, 0x41, 0], '>': [0, 0x41, 0x22, 0x14, 8], '=': [0x14, 0x14, 0x14, 0x14, 0x14], ',': [0, 0x50, 0x30, 0, 0], '_': [0x40, 0x40, 0x40, 0x40, 0x40], '(': [0, 0x1c, 0x22, 0x41, 0], ')': [0, 0x41, 0x22, 0x1c, 0],
  '0': [0x3e, 0x51, 0x49, 0x45, 0x3e], '1': [0, 0x42, 0x7f, 0x40, 0], '2': [0x42, 0x61, 0x51, 0x49, 0x46], '3': [0x21, 0x41, 0x45, 0x4b, 0x31],
  '4': [0x18, 0x14, 0x12, 0x7f, 0x10], '5': [0x27, 0x45, 0x45, 0x45, 0x39], '6': [0x3c, 0x4a, 0x49, 0x49, 0x30], '7': [1, 0x71, 9, 5, 3],
  '8': [0x36, 0x49, 0x49, 0x49, 0x36], '9': [6, 0x49, 0x49, 0x29, 0x1e],
  A: [0x7e, 0x11, 0x11, 0x11, 0x7e], B: [0x7f, 0x49, 0x49, 0x49, 0x36], C: [0x3e, 0x41, 0x41, 0x41, 0x22], D: [0x7f, 0x41, 0x41, 0x22, 0x1c],
  E: [0x7f, 0x49, 0x49, 0x49, 0x41], F: [0x7f, 9, 9, 9, 1], G: [0x3e, 0x41, 0x49, 0x49, 0x7a], H: [0x7f, 8, 8, 8, 0x7f],
  I: [0, 0x41, 0x7f, 0x41, 0], J: [0x20, 0x40, 0x41, 0x3f, 1], K: [0x7f, 8, 0x14, 0x22, 0x41], L: [0x7f, 0x40, 0x40, 0x40, 0x40],
  M: [0x7f, 2, 0x0c, 2, 0x7f], N: [0x7f, 4, 8, 0x10, 0x7f], O: [0x3e, 0x41, 0x41, 0x41, 0x3e], P: [0x7f, 9, 9, 9, 6],
  Q: [0x3e, 0x41, 0x51, 0x21, 0x5e], R: [0x7f, 9, 0x19, 0x29, 0x46], S: [0x46, 0x49, 0x49, 0x49, 0x31], T: [1, 1, 0x7f, 1, 1],
  U: [0x3f, 0x40, 0x40, 0x40, 0x3f], V: [0x1f, 0x20, 0x40, 0x20, 0x1f], W: [0x3f, 0x40, 0x38, 0x40, 0x3f], X: [0x63, 0x14, 8, 0x14, 0x63],
  Y: [7, 8, 0x70, 8, 7], Z: [0x61, 0x51, 0x49, 0x45, 0x43],
};

// The built-in pictures, as lines in a 100 × 100 box (y down): every brick draws them its own way
// (the NXT and EV3 programs with their line and circle commands, the simulator and live programs
// through Lcd). [kind, ...numbers]: circle cx cy r | line x1 y1 x2 y2 | poly x1 y1 x2 y2 …
const arc = (cx, cy, r, from, to, n = 8) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / n) * Math.PI) / 180;
    return [Math.round(cx + r * Math.cos(a)), Math.round(cy + r * Math.sin(a))];
  }).flat();
export const PICTURES = {
  happy: [['circle', 50, 50, 46], ['circle', 34, 38, 6], ['circle', 66, 38, 6], ['poly', ...arc(50, 52, 26, 20, 160)]],
  sad: [['circle', 50, 50, 46], ['circle', 34, 38, 6], ['circle', 66, 38, 6], ['poly', ...arc(50, 88, 24, 205, 335)]],
  surprised: [['circle', 50, 50, 46], ['circle', 34, 36, 7], ['circle', 66, 36, 7], ['circle', 50, 70, 11]],
  heart: [['poly', 50, 90, 12, 50, ...arc(30, 34, 20, 165, 330, 6), 50, 30, ...arc(70, 34, 20, 210, 375, 6), 88, 50, 50, 90]],
  star: [['poly', 50, 4, 61, 38, 97, 38, 68, 59, 79, 94, 50, 72, 21, 94, 32, 59, 3, 38, 39, 38, 50, 4]],
  up: [['poly', 50, 6, 90, 50, 64, 50, 64, 94, 36, 94, 36, 50, 10, 50, 50, 6]],
  down: [['poly', 50, 94, 90, 50, 64, 50, 64, 6, 36, 6, 36, 50, 10, 50, 50, 94]],
  left: [['poly', 6, 50, 50, 10, 50, 36, 94, 36, 94, 64, 50, 64, 50, 90, 6, 50]],
  right: [['poly', 94, 50, 50, 10, 50, 36, 6, 36, 6, 64, 50, 64, 50, 90, 94, 50]],
  yes: [['poly', 8, 54, 36, 84, 92, 18]],
  no: [['line', 12, 12, 88, 88], ['line', 88, 12, 12, 88]],
  robot: [['poly', 18, 26, 82, 26, 82, 86, 18, 86, 18, 26], ['circle', 36, 48, 7], ['circle', 64, 48, 7], ['line', 36, 70, 64, 70], ['line', 50, 26, 50, 10], ['circle', 50, 7, 4]],
};
export const PICTURE_IDS = Object.keys(PICTURES);

/**
 * The picture's shapes fitted into a w × h screen (a square in the middle), in screen dots, y down.
 * Returns [{ kind: 'line', x1, y1, x2, y2 } | { kind: 'circle', x, y, r }].
 */
export function pictureShapes(id, w, h) {
  const side = Math.min(w, h) - 4;
  const ox = Math.round((w - side) / 2);
  const oy = Math.round((h - side) / 2);
  const k = side / 100;
  const p = (v, o) => Math.round(o + v * k);
  const out = [];
  for (const [kind, ...n] of PICTURES[id] ?? []) {
    if (kind === 'circle') out.push({ kind, x: p(n[0], ox), y: p(n[1], oy), r: Math.max(1, Math.round(n[2] * k)) });
    else for (let i = 0; i + 3 < n.length; i += 2) out.push({ kind: 'line', x1: p(n[i], ox), y1: p(n[i + 1], oy), x2: p(n[i + 2], ox), y2: p(n[i + 3], oy) });
  }
  return out;
}

export class Lcd {
  constructor(w = 100, h = 64) {
    this.w = w;
    this.h = h;
    this.px = new Uint8Array(w * h);
  }

  clear() {
    this.px.fill(0);
  }

  dot(x, y, on = 1) {
    x = Math.round(x);
    y = Math.round(y);
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = on ? 1 : 0;
  }

  get(x, y) {
    return this.px[y * this.w + x];
  }

  line(x1, y1, x2, y2, on = 1) {
    x1 = Math.round(x1);
    y1 = Math.round(y1);
    x2 = Math.round(x2);
    y2 = Math.round(y2);
    const dx = Math.abs(x2 - x1);
    const dy = -Math.abs(y2 - y1);
    const sx = x1 < x2 ? 1 : -1;
    const sy = y1 < y2 ? 1 : -1;
    let err = dx + dy;
    for (let n = 0; n < 1000; n++) {
      this.dot(x1, y1, on);
      if (x1 === x2 && y1 === y2) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x1 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y1 += sy;
      }
    }
  }

  circle(cx, cy, r, on = 1) {
    let x = Math.round(r);
    let y = 0;
    let err = 1 - x;
    while (x >= y) {
      for (const [a, b] of [[x, y], [y, x], [-y, x], [-x, y], [-x, -y], [-y, -x], [y, -x], [x, -y]]) this.dot(cx + a, cy + b, on);
      y++;
      if (err < 0) err += 2 * y + 1;
      else {
        x--;
        err += 2 * (y - x) + 1;
      }
    }
  }

  rect(x, y, w, h, on = 1) {
    this.line(x, y, x + w, y, on);
    this.line(x + w, y, x + w, y + h, on);
    this.line(x + w, y + h, x, y + h, on);
    this.line(x, y + h, x, y, on);
  }

  /** Text in the 5 × 7 font, 6 dots a letter; (x, y) is the top left corner. */
  text(x, y, s) {
    for (const ch of String(s).toUpperCase()) {
      const cols = FONT[ch] ?? FONT['?'];
      cols.forEach((c, i) => {
        for (let b = 0; b < 8; b++) if (c & (1 << b)) this.dot(x + i, y + b);
      });
      x += 6;
    }
  }

  picture(id) {
    for (const s of pictureShapes(id, this.w, this.h)) {
      if (s.kind === 'circle') this.circle(s.x, s.y, s.r);
      else this.line(s.x1, s.y1, s.x2, s.y2);
    }
  }

  /** The NXT's layout: h/8 pages of w bytes, bit 0 = the top dot of the column. */
  toPages() {
    const out = new Uint8Array((this.w * this.h) / 8);
    for (let page = 0; page < this.h / 8; page++)
      for (let x = 0; x < this.w; x++) {
        let b = 0;
        for (let bit = 0; bit < 8; bit++) if (this.px[(page * 8 + bit) * this.w + x]) b |= 1 << bit;
        out[page * this.w + x] = b;
      }
    return out;
  }

  /** The other way: dots from the NXT's pages. */
  static fromPages(bytes, w = 100, h = 64) {
    const lcd = new Lcd(w, h);
    for (let page = 0; page < h / 8; page++)
      for (let x = 0; x < w; x++) {
        const b = bytes[page * w + x] ?? 0;
        for (let bit = 0; bit < 8; bit++) if (b & (1 << bit)) lcd.px[(page * 8 + bit) * w + x] = 1;
      }
    return lcd;
  }
}

// Blocks draw on a logical screen of 100 × 64 dots (the NXT's), y down. A bigger screen (EV3: 178 × 128)
// gets the same picture scaled up and centred.
export const SCREEN = { w: 100, h: 64 };
export function screenScale(w, h) {
  const k = Math.min(w / SCREEN.w, h / SCREEN.h);
  return { k, ox: Math.round((w - SCREEN.w * k) / 2), oy: Math.round((h - SCREEN.h * k) / 2) };
}
/** Shapes in logical dots → the w × h screen's dots. */
export function fitShapes(shapes, w, h) {
  const { k, ox, oy } = screenScale(w, h);
  const X = (v) => Math.round(ox + v * k);
  const Y = (v) => Math.round(oy + v * k);
  return shapes.map((s) =>
    s.kind === 'line' ? { kind: 'line', x1: X(s.x1), y1: Y(s.y1), x2: X(s.x2), y2: Y(s.y2) }
      : s.kind === 'circle' ? { kind: 'circle', x: X(s.x), y: Y(s.y), r: Math.max(1, Math.round(s.r * k)) }
        : { kind: 'dot', x: X(s.x), y: Y(s.y) });
}
/** Draw logical shapes on an Lcd of any size. */
export function drawOn(lcd, shapes) {
  for (const s of fitShapes(shapes, lcd.w, lcd.h)) {
    if (s.kind === 'line') lcd.line(s.x1, s.y1, s.x2, s.y2);
    else if (s.kind === 'circle') lcd.circle(s.x, s.y, s.r);
    else lcd.dot(s.x, s.y);
  }
}

// Labels of the pictures in block menus: the same in every language
export const PICTURE_EMOJI = { happy: '🙂', sad: '🙁', surprised: '😮', heart: '❤️', star: '⭐', up: '⬆️', down: '⬇️', left: '⬅️', right: '➡️', yes: '✔️', no: '❌', robot: '🤖' };

// The pictures on a 5 × 5 light matrix: rows top to bottom, '#' lit
const M5 = {
  happy: ['.....', '.#.#.', '.....', '#...#', '.###.'],
  sad: ['.....', '.#.#.', '.....', '.###.', '#...#'],
  surprised: ['.#.#.', '.....', '..#..', '.#.#.', '..#..'],
  heart: ['.#.#.', '#####', '#####', '.###.', '..#..'],
  star: ['..#..', '.###.', '#####', '.###.', '.#.#.'],
  up: ['..#..', '.###.', '#.#.#', '..#..', '..#..'],
  down: ['..#..', '..#..', '#.#.#', '.###.', '..#..'],
  left: ['..#..', '.#...', '#####', '.#...', '..#..'],
  right: ['..#..', '...#.', '#####', '...#.', '..#..'],
  yes: ['.....', '....#', '...#.', '#.#..', '.#...'],
  no: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  robot: ['#####', '#.#.#', '#####', '.#.#.', '##.##'],
};
/** A matrix picture as 25 bits: bit 0 top left, row by row. */
export function matrixBits(id) {
  let b = 0;
  (M5[id] ?? []).forEach((row, r) => [...row].forEach((ch, c) => ch === '#' && (b |= 1 << (r * 5 + c))));
  return b >>> 0;
}
