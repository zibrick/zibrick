// Drawing a field (lib/fieldMap.js) on a canvas in field centimetres: the simulator and the
// field editor draw it the same way.

import { FIELD_W, FIELD_H, LINE_W } from './fieldMap.js';

// NXT color numbers → paint
export const SPOT_PAINT = { 1: '#111', 2: '#1e6bff', 3: '#18a84b', 4: '#ffd21f', 5: '#e8262b', 6: '#f4f4f4' };

/** A crate: a box with planks across. */
export function drawCrate(g, o, dark) {
  g.fillStyle = dark ? '#2a2016' : '#c9a36b';
  g.strokeStyle = '#ffb000';
  g.lineWidth = 1.5;
  g.fillRect(o.x, o.y, o.w, o.h);
  g.strokeRect(o.x, o.y, o.w, o.h);
  g.beginPath();
  g.moveTo(o.x, o.y);
  g.lineTo(o.x + o.w, o.y + o.h);
  g.moveTo(o.x + o.w, o.y);
  g.lineTo(o.x, o.y + o.h);
  g.stroke();
}

/**
 * The floor: spots, the lines (or the standard oval when `field` is null), walls, crates, and in
 * the editor (`showStart`) where robot 1 starts. col: { line, wall } colors of the theme.
 */
export function drawField(g, field, { col, dark, showStart = false, accent = '#9cff3d' }) {
  for (const s of field?.spots ?? []) {
    g.fillStyle = SPOT_PAINT[s.c];
    g.beginPath();
    g.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    g.fill();
    if (s.c === 6 || (s.c === 1 && dark)) {
      g.strokeStyle = 'rgba(128,128,128,0.6)';
      g.lineWidth = 0.6;
      g.stroke();
    }
  }
  g.strokeStyle = col.line;
  g.lineWidth = LINE_W;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (!field || field.oval) {
    g.beginPath();
    g.ellipse(FIELD_W / 2, FIELD_H / 2, 100, 55, 0, 0, Math.PI * 2);
    g.stroke();
  }
  for (const l of field?.lines ?? []) {
    g.beginPath();
    g.moveTo(l[0], l[1]);
    if (l.length === 2) g.lineTo(l[0] + 0.01, l[1]);
    for (let i = 2; i + 1 < l.length; i += 2) g.lineTo(l[i], l[i + 1]);
    g.stroke();
  }
  g.lineCap = 'butt';
  for (const w of field?.walls ?? []) {
    g.fillStyle = col.wall;
    g.fillRect(w.x, w.y, w.w, w.h);
  }
  for (const c of field?.crates ?? []) drawCrate(g, c, dark);
  if (showStart && field?.start) {
    const { x, y, h } = field.start;
    g.save();
    g.translate(x, y);
    g.rotate((h * Math.PI) / 180);
    g.strokeStyle = accent;
    g.fillStyle = accent + '33';
    g.lineWidth = 1.5;
    g.setLineDash([3, 2]);
    g.beginPath();
    g.roundRect(-9, -8, 18, 16, 3);
    g.fill();
    g.stroke();
    g.setLineDash([]);
    g.beginPath(); // which way it faces
    g.moveTo(4, -5);
    g.lineTo(12, 0);
    g.lineTo(4, 5);
    g.stroke();
    g.restore();
  }
}
