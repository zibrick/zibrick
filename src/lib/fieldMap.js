// A field of the simulator drawn by the user (components/FieldEditor.vue): black lines to follow,
// walls, crates, colored spots, where robot 1 starts. Field 300 × 200 cm (simulator.js FIELD),
// y points down. null = the standard field: the oval line, nothing else.
//
// { v: 1,
//   oval:   true — keep the standard oval line too,
//   lines:  [[x, y, x, y, …]] — drawn strokes (cm), LINE_W wide,
//   walls:  [{ x, y, w, h }] — the robot can't pass, the ultrasonic sensor sees them,
//   crates: [{ x, y, w, h }] — the same, drawn as crates,
//   spots:  [{ x, y, r, c }] — a colored circle on the floor, c = NXT color number 1–6,
//   start:  { x, y, h } | null — robot 1's place and heading in degrees (0 = right, 90 = down) }

export const FIELD_W = 300;
export const FIELD_H = 200;
export const LINE_W = 7; // the standard oval's width too (simulator.js onLine: ±6 % of 55 cm ≈ 3.5 cm each side)
export const SPOT_COLORS = [1, 2, 3, 4, 5, 6]; // black, blue, green, yellow, red, white (NXT numbers)
export const LIMITS = { lines: 60, points: 4000, walls: 80, crates: 40, spots: 60 };

const num = (v, lo, hi) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(Math.min(hi, Math.max(lo, n)) * 10) / 10 : null;
};
const rect = (o) => {
  const x = num(o?.x, 0, FIELD_W);
  const y = num(o?.y, 0, FIELD_H);
  const w = num(o?.w, 2, FIELD_W);
  const h = num(o?.h, 2, FIELD_H);
  return x == null || y == null || w == null || h == null ? null : { x, y, w: Math.min(w, FIELD_W - x), h: Math.min(h, FIELD_H - y) };
};

export const emptyField = () => ({ v: 1, oval: false, lines: [], walls: [], crates: [], spots: [], start: null });

/** A field from a file or a link: only what is known, numbers in range, not too much of anything. null if it isn't one. */
export function normField(f) {
  if (!f || typeof f !== 'object' || f.v !== 1) return null;
  const out = emptyField();
  out.oval = f.oval === true;
  let points = 0;
  for (const l of Array.isArray(f.lines) ? f.lines.slice(0, LIMITS.lines) : []) {
    if (!Array.isArray(l)) continue;
    const pts = [];
    for (let i = 0; i + 1 < l.length && points < LIMITS.points; i += 2, points++) {
      const x = num(l[i], 0, FIELD_W);
      const y = num(l[i + 1], 0, FIELD_H);
      if (x != null && y != null) pts.push(x, y);
    }
    if (pts.length >= 2) out.lines.push(pts);
  }
  for (const key of ['walls', 'crates']) {
    out[key] = (Array.isArray(f[key]) ? f[key].slice(0, LIMITS[key]) : []).map(rect).filter(Boolean);
  }
  out.spots = (Array.isArray(f.spots) ? f.spots.slice(0, LIMITS.spots) : [])
    .map((s) => ({ x: num(s?.x, 0, FIELD_W), y: num(s?.y, 0, FIELD_H), r: num(s?.r, 3, 60), c: SPOT_COLORS.includes(s?.c) ? s.c : null }))
    .filter((s) => s.x != null && s.y != null && s.r != null && s.c != null);
  if (f.start && typeof f.start === 'object') {
    const x = num(f.start.x, 8, FIELD_W - 8);
    const y = num(f.start.y, 8, FIELD_H - 8);
    const h = num(f.start.h, -360, 360);
    if (x != null && y != null) out.start = { x, y, h: h ?? 0 };
  }
  return out;
}

export const isEmptyField = (f) => !f || (!f.oval && !f.lines.length && !f.walls.length && !f.crates.length && !f.spots.length && !f.start);

// distance from (px, py) to the segment (ax, ay)–(bx, by)
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** The standard oval line (300 × 200 field: centre, 100 × 55 cm half axes). */
export function onOval(x, y) {
  const nx = (x - FIELD_W / 2) / 100;
  const ny = (y - FIELD_H / 2) / 55;
  return Math.abs(Math.hypot(nx, ny) - 1) < 0.06;
}

/** Is there a black line under (x, y)? */
export function onLineAt(field, x, y) {
  if (!field) return onOval(x, y);
  if (field.oval && onOval(x, y)) return true;
  for (const l of field.lines) {
    if (l.length === 2 && Math.hypot(x - l[0], y - l[1]) < LINE_W / 2) return true;
    for (let i = 0; i + 3 < l.length; i += 2) if (segDist(x, y, l[i], l[i + 1], l[i + 2], l[i + 3]) < LINE_W / 2) return true;
  }
  return false;
}

/** The color on the floor at (x, y), as NXT color numbers: a spot (the last drawn on top), a line (1 black), else 6 white. */
export function colorAt(field, x, y) {
  if (field) {
    for (let i = field.spots.length - 1; i >= 0; i--) {
      const s = field.spots[i];
      if (Math.hypot(x - s.x, y - s.y) <= s.r) return s.c;
    }
  }
  return onLineAt(field, x, y) ? 1 : 6;
}

/** Reflected light 0–100 of an NXT color: what a light sensor sees over it. */
export const REFLECT = { 1: 8, 2: 25, 3: 32, 4: 62, 5: 52, 6: 70 };

/** What stops the robot: walls and crates as rectangles. */
export const obstaclesOf = (field) => (field ? [...field.walls, ...field.crates] : []);

/** Remove the thing nearest to (x, y) within `reach` cm (the eraser). Returns true if something went. */
export function eraseAt(field, x, y, reach = 8) {
  const inRect = (o) => x >= o.x - reach / 2 && x <= o.x + o.w + reach / 2 && y >= o.y - reach / 2 && y <= o.y + o.h + reach / 2;
  for (let i = field.spots.length - 1; i >= 0; i--) {
    if (Math.hypot(x - field.spots[i].x, y - field.spots[i].y) <= field.spots[i].r + reach / 2) return !!field.spots.splice(i, 1);
  }
  for (const key of ['crates', 'walls']) {
    const i = field[key].findLastIndex(inRect);
    if (i >= 0) return !!field[key].splice(i, 1);
  }
  const i = field.lines.findLastIndex((l) => {
    if (l.length === 2) return Math.hypot(x - l[0], y - l[1]) < reach;
    for (let j = 0; j + 3 < l.length; j += 2) if (segDist(x, y, l[j], l[j + 1], l[j + 2], l[j + 3]) < reach) return true;
    return false;
  });
  if (i >= 0) return !!field.lines.splice(i, 1);
  if (field.start && Math.hypot(x - field.start.x, y - field.start.y) < 12) {
    field.start = null;
    return true;
  }
  return false;
}

/** Thin out a stroke: drop points closer than `step` cm to the last kept one. */
export function simplify(pts, step = 2) {
  if (pts.length <= 4) return pts;
  const out = [pts[0], pts[1]];
  for (let i = 2; i < pts.length; i += 2) {
    const last = out.length - 2;
    if (Math.hypot(pts[i] - out[last], pts[i + 1] - out[last + 1]) >= step || i === pts.length - 2) out.push(pts[i], pts[i + 1]);
  }
  return out;
}

/** NXT color numbers → LEGO color numbers (Powered Up, SPIKE): the same as trackActions.js. */
export const NXT_TO_LEGO = { 1: 0, 2: 3, 3: 6, 4: 7, 5: 9, 6: 10, 7: 11 };
