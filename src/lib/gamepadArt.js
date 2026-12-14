// Drawings of gamepads for the button mapping window (components/GamepadDiagram.vue): the shape of
// each family and where its buttons are, in the browser's standard mapping (w3.org/TR/gamepad):
// 0–3 face (bottom, right, left, top), 4/5 bumpers, 6/7 triggers, 8/9 select/start, 10/11 stick
// presses, 12–15 d-pad, 16 home, 17 touchpad (PlayStation) / capture (Nintendo).
// Own line drawings of the general shapes, not copies of any maker's artwork. viewBox 0 0 320 200.
//   part: { i, kind: 'circle' | 'rect' | 'path', x, y (label), r | w, h, rx | d, color?, font?, stick? }

export const PAD_VIEWBOX = '0 0 320 200';

// mirror an x coordinate across the middle (the pads are symmetric)
const M = (x) => 320 - x;

// ---- shoulders: the bumper is a band just outside the top corner of the body, the trigger a band
// outside the bumper; both follow the body's own outline (the corner curve of each body below)

const cubic = ([x0, y0], [x1, y1], [x2, y2], [x3, y3], n = 32) =>
  Array.from({ length: n + 1 }, (_, k) => {
    const t = k / n;
    const u = 1 - t;
    return [u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3];
  });

// the left top corner of each body, from the middle of the top edge outward and down (as in BODIES)
const CORNERS = {
  sony: [[116, 47], ...cubic([98, 50], [90, 50], [80, 50], [72, 50], 4).slice(1), ...cubic([72, 50], [46, 50], [26, 66], [18, 96]).slice(1)],
  xbox: [...cubic([124, 46], [114, 47], [104, 48.5], [96, 50], 4), ...cubic([96, 50], [58, 48], [32, 68], [20, 104]).slice(1)],
  nintendo: [...cubic([126, 47], [116, 48], [106, 49], [98, 50], 4), ...cubic([98, 50], [60, 50], [36, 70], [24, 106]).slice(1)],
};

/** The outline from arc length s0 to s1, pushed `off` outward (away from the body). */
function offsetRun(pts, s0, s1, off) {
  const out = [];
  let s = 0;
  for (let k = 1; k < pts.length; k++) {
    const [ax, ay] = pts[k - 1];
    const [bx, by] = pts[k];
    const len = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.ceil(len / 3));
    for (let j = k === 1 ? 0 : 1; j <= steps; j++) {
      const at = s + (len * j) / steps;
      if (at < s0 || at > s1) continue;
      const x = ax + ((bx - ax) * j) / steps;
      const y = ay + ((by - ay) * j) / steps;
      // the outline runs left, then down: (−dy, dx) points away from the body (up, then left)
      const nx = -(by - ay) / len;
      const ny = (bx - ax) / len;
      out.push([x + nx * off, y + ny * off]);
    }
    s += len;
  }
  return out;
}

const fmt = (pts) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' L');

/** A bumper: a bar along the outline between offsets o0 and o1 with round ends; its label point in the middle. */
function bar(pts, s0, s1, o0, o1, mirror) {
  let inner = offsetRun(pts, s0, s1, o0);
  let outer = offsetRun(pts, s0, s1, o1).reverse();
  if (mirror) [inner, outer] = [inner.map(([x, y]) => [M(x), y]), outer.map(([x, y]) => [M(x), y])];
  const mid = offsetRun(pts, (s0 + s1) / 2 - 1, (s0 + s1) / 2 + 1, (o0 + o1) / 2)[0];
  const r = ((o1 - o0) / 2).toFixed(1);
  const sweep = mirror ? 0 : 1; // the caps bulge out past the ends
  const p = ([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`;
  const d = `M${fmt(inner)} A${r},${r} 0 0 ${sweep} ${p(outer[0])} L${fmt(outer)} A${r},${r} 0 0 ${sweep} ${p(inner[0])} Z`;
  return { d, x: mirror ? M(mid[0]) : mid[0], y: mid[1] };
}

/** The outward normal and point of the outline at arc length `at`, `off` out. */
function normalAt(pts, at, off) {
  const [a] = offsetRun(pts, at - 2, at + 2, off);
  const [c] = offsetRun(pts, at - 2, at + 2, off + 1);
  return { x: a[0], y: a[1], nx: c[0] - a[0], ny: c[1] - a[1] };
}

// a trigger seen from the front: a rounded tab, its foot hidden behind the bumper (local: base at 0, up is −y)
const TAB = [['M', [-20, 6]], ['C', [-20, -10], [-11, -19], [0, -19]], ['L', [6, -19]], ['C', [15, -19], [20, -12], [20, -3]], ['L', [20, 6]]];

/** The trigger tab stood on the outline at arc length `at`, `off` out, tilted with the shoulder. */
function tab(pts, at, off, mirror) {
  const n = normalAt(pts, at, off);
  const th = Math.atan2(n.nx, -n.ny); // turns "up" to the outward normal
  const [c, s] = [Math.cos(th), Math.sin(th)];
  const place = ([x, y]) => {
    const px = n.x + x * c - y * s;
    const py = n.y + x * s + y * c;
    return `${(mirror ? M(px) : px).toFixed(1)},${py.toFixed(1)}`;
  };
  // placed on the left shoulder, then the whole thing mirrored for the right one
  const d = TAB.map(([cmd, ...ps]) => cmd + ps.map(place).join(' ')).join(' ') + ' Z';
  const [tx, ty] = place([0, -8]).split(',').map(Number);
  return { d, x: tx, y: ty };
}

function shoulders(family) {
  const pts = CORNERS[family];
  const parts = [];
  for (const mirror of [false, true]) {
    const tr = tab(pts, 40, 9, mirror);
    const bu = bar(pts, 10, 70, 1.5, 11, mirror);
    parts.push({ i: mirror ? 7 : 6, kind: 'path', d: tr.d, x: tr.x, y: tr.y, font: 8 });
    parts.push({ i: mirror ? 5 : 4, kind: 'path', d: bu.d, x: bu.x, y: bu.y, font: 6.5 });
  }
  return parts;
}

// the d-pad: one cross, each arm a button
function dpad(cx, cy, arm = 17, w = 15) {
  const h = w / 2;
  const arms = [
    [12, `M${cx - h},${cy - h} V${cy - arm} Q${cx - h},${cy - arm - 3} ${cx},${cy - arm - 3} Q${cx + h},${cy - arm - 3} ${cx + h},${cy - arm} V${cy - h} L${cx},${cy} Z`, cx, cy - arm + 5],
    [13, `M${cx - h},${cy + h} V${cy + arm} Q${cx - h},${cy + arm + 3} ${cx},${cy + arm + 3} Q${cx + h},${cy + arm + 3} ${cx + h},${cy + arm} V${cy + h} L${cx},${cy} Z`, cx, cy + arm - 5],
    [14, `M${cx - h},${cy - h} H${cx - arm} Q${cx - arm - 3},${cy - h} ${cx - arm - 3},${cy} Q${cx - arm - 3},${cy + h} ${cx - arm},${cy + h} H${cx - h} L${cx},${cy} Z`, cx - arm + 5, cy],
    [15, `M${cx + h},${cy - h} H${cx + arm} Q${cx + arm + 3},${cy - h} ${cx + arm + 3},${cy} Q${cx + arm + 3},${cy + h} ${cx + arm},${cy + h} H${cx + h} L${cx},${cy} Z`, cx + arm - 5, cy],
  ];
  const glyphs = { 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
  return arms.map(([i, d, x, y]) => ({ i, kind: 'path', d, x, y, glyph: glyphs[i] }));
}

// the four face buttons in a diamond; `glyphs`: drawn symbols instead of letters (PlayStation)
const face = (cx, cy, colors, glyphs = [], gap = 21, r = 10.5) => [
  { i: 3, kind: 'circle', x: cx, y: cy - gap, r, color: colors[3], glyph: glyphs[3] },
  { i: 0, kind: 'circle', x: cx, y: cy + gap, r, color: colors[0], glyph: glyphs[0] },
  { i: 2, kind: 'circle', x: cx - gap, y: cy, r, color: colors[2], glyph: glyphs[2] },
  { i: 1, kind: 'circle', x: cx + gap, y: cy, r, color: colors[1], glyph: glyphs[1] },
];

/** A symbol drawn with lines, centred at (x, y): the PlayStation shapes and the d-pad arrows. */
export function glyphPath(glyph, x, y, s = 4.5) {
  switch (glyph) {
    case 'cross':
      return `M${x - s},${y - s} L${x + s},${y + s} M${x + s},${y - s} L${x - s},${y + s}`;
    case 'circle':
      return `M${x - s},${y} a${s},${s} 0 1 0 ${2 * s},0 a${s},${s} 0 1 0 ${-2 * s},0`;
    case 'square':
      return `M${x - s},${y - s} h${2 * s} v${2 * s} h${-2 * s} Z`;
    case 'triangle':
      return `M${x},${y - s * 1.1} L${x + s * 1.1},${y + s * 0.8} L${x - s * 1.1},${y + s * 0.8} Z`;
    case 'up':
      return `M${x - 3},${y + 1.5} L${x},${y - 2} L${x + 3},${y + 1.5} Z`;
    case 'down':
      return `M${x - 3},${y - 1.5} L${x},${y + 2} L${x + 3},${y - 1.5} Z`;
    case 'left':
      return `M${x + 1.5},${y - 3} L${x - 2},${y} L${x + 1.5},${y + 3} Z`;
    case 'right':
      return `M${x - 1.5},${y - 3} L${x + 2},${y} L${x - 1.5},${y + 3} Z`;
    default:
      return '';
  }
}

const stick = (i, x, y, axis) => ({ i, kind: 'circle', x, y, r: 21, stick: axis });

// PlayStation: green triangle, red circle, blue cross, pink square
const SONY_COLORS = ['#7fb2ff', '#ff6b78', '#f58fd8', '#45d6b0'];
// Xbox: green A, red B, blue X, yellow Y
const XBOX_COLORS = ['#6fd04a', '#ff5f5f', '#4aa8ff', '#ffd23f'];

const BODIES = {
  // a long body with grips going far down, the touchpad between the two halves
  sony:
    'M98,50 C118,44 202,44 222,50 L248,50 C274,50 294,66 302,96 C312,134 318,172 302,190 C290,201 270,198 258,182' +
    ' C248,168 238,152 224,148 L96,148 C82,152 72,168 62,182 C50,198 30,201 18,190 C2,172 8,134 18,96 C26,66 46,50 72,50 Z',
  // rounder, the grips shorter and fuller
  xbox:
    'M96,50 C124,44 196,44 224,50 C262,48 288,68 300,104 C312,142 306,180 284,188 C266,194 254,178 240,162' +
    ' C230,152 216,148 200,148 L120,148 C104,148 90,152 80,162 C66,178 54,194 36,188 C14,180 8,142 20,104 C32,68 58,48 96,50 Z',
  // like the Xbox pad, with the grips a little slimmer
  nintendo:
    'M98,50 C126,45 194,45 222,50 C260,50 284,70 296,106 C308,144 304,180 284,188 C268,194 256,180 244,164' +
    ' C234,152 218,148 202,148 L118,148 C102,148 86,152 76,164 C64,180 52,194 36,188 C16,180 12,144 24,106 C36,70 60,50 98,50 Z',
};

/**
 * The drawing for a pad family ('sony' | 'xbox' | 'nintendo' | 'other'); `count`: how many buttons an
 * unknown pad has. → { body: path | null, parts }
 */
export function padLayout(family, count = 12) {
  if (family === 'other') {
    // a pad the browser doesn't know: where its buttons are is unknown, so a plain gamepad with as many
    // numbered buttons as it has across the top, and its two sticks
    const n = Math.max(count, 12);
    const rows = n > 16 ? 3 : 2;
    const perRow = Math.ceil(n / rows);
    const gap = Math.min(27, 210 / perRow);
    const r = Math.min(10.5, gap / 2 - 1.5);
    const parts = Array.from({ length: n }, (_, i) => ({
      i,
      kind: 'circle',
      x: 160 + ((i % perRow) - (perRow - 1) / 2) * gap,
      y: (rows === 3 ? 66 : 74) + Math.floor(i / perRow) * (rows === 3 ? 22 : 26),
      r,
      font: r < 9 ? 6.5 : 8,
    }));
    return { body: BODIES.xbox, parts: [...parts, stick(-1, 112, 138, 0), stick(-2, 208, 138, 2)] };
  }
  if (family === 'sony') {
    return {
      body: BODIES.sony,
      parts: [
        ...shoulders('sony'),
        { i: 17, kind: 'rect', x: 160, y: 80, w: 78, h: 46, rx: 7, font: 7 },
        { i: 8, kind: 'rect', x: 108, y: 66, w: 8, h: 16, rx: 4, font: 0 },
        { i: 9, kind: 'rect', x: 212, y: 66, w: 8, h: 16, rx: 4, font: 0 },
        ...dpad(72, 98),
        ...face(248, 98, SONY_COLORS, ['cross', 'circle', 'square', 'triangle']),
        { i: 16, kind: 'circle', x: 160, y: 124, r: 7, font: 6 },
        stick(10, 116, 136, 0),
        stick(11, 204, 136, 2),
      ],
    };
  }
  // Xbox and Nintendo: the left stick up, the d-pad below and inside it
  const xbox = family === 'xbox';
  return {
    body: BODIES[family],
    parts: [
      ...shoulders(family),
      ...(xbox
        ? [
            { i: 16, kind: 'circle', x: 160, y: 72, r: 11, font: 6 },
            { i: 8, kind: 'circle', x: 138, y: 98, r: 6, font: 0 },
            { i: 9, kind: 'circle', x: 182, y: 98, r: 6, font: 0 },
          ]
        : [
            { i: 8, kind: 'circle', x: 134, y: 80, r: 6, font: 9 },
            { i: 9, kind: 'circle', x: 186, y: 80, r: 6, font: 9 },
            { i: 17, kind: 'rect', x: 146, y: 104, w: 11, h: 11, rx: 2, font: 0 },
            { i: 16, kind: 'circle', x: 174, y: 104, r: 6.5, font: 0 },
          ]),
      stick(10, 80, 98, 0),
      ...dpad(120, 140),
      ...face(244, 96, xbox ? XBOX_COLORS : []),
      stick(11, 202, 140, 2),
    ],
  };
}
