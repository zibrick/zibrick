// Line charts of sensor values over time (pure, tested in Node).

/**
 * An SVG path for one series: points [{ t, v }] (ms, number or null), drawn between t0 and t1
 * in a w × h box. A gap (null) breaks the line. lo / hi: the value range shown (own range by
 * default, a flat line gets ±1 around it).
 */
export function seriesPath(points, t0, t1, w, h, { lo, hi } = {}) {
  const shown = points.filter((p) => p.t >= t0 - 1000 && p.t <= t1);
  const vals = shown.map((p) => p.v).filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!vals.length) return { d: '', lo: null, hi: null };
  lo ??= Math.min(...vals);
  hi ??= Math.max(...vals);
  if (hi === lo) {
    lo -= 1;
    hi += 1;
  }
  const pad = 2;
  const x = (t) => ((t - t0) / (t1 - t0)) * w;
  const y = (v) => pad + (1 - (v - lo) / (hi - lo)) * (h - 2 * pad);
  let d = '';
  let pen = false;
  for (const p of shown) {
    if (typeof p.v !== 'number' || !Number.isFinite(p.v)) {
      pen = false;
      continue;
    }
    d += `${pen ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`;
    pen = true;
  }
  return { d, lo, hi };
}

/** Time axis marks for a window of `sec` seconds: every 5 / 10 / 15 s, as negative seconds. */
export function timeTicks(sec) {
  const step = sec <= 15 ? 5 : sec <= 40 ? 10 : 15;
  const out = [];
  for (let s = 0; s <= sec; s += step) out.push(-s);
  return out;
}

/** CSV of the timeline: seconds from the first row, then one column per port. */
export function timelineCsv(timeline, heads) {
  const t0 = timeline[0]?.t ?? 0;
  const rows = timeline.map((r) => [((r.t - t0) / 1000).toFixed(2), ...r.v.map((v) => (v ?? ''))]);
  return [['time_s', ...heads], ...rows].map((r) => r.join(',')).join('\n');
}
