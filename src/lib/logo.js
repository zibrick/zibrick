// The ZiBrick logo (chosen 2026-12-13): a Technic brick with two studs, a shock absorber pinned
// to its right hole and to a beam below, and the point of a lightning bolt under the beam.
//
// One description, three outputs: the SVG markup for the header, the splash and the site
// (logoMarkup), and plain shapes for the icon rasterizer (scripts/make-icons.mjs). Coordinates are
// in a 0..100 box; the mark sits in LOGO_VIEWBOX. Holes and the gaps between overlapping parts are
// painted in the background colour, so each part can move on its own in the animations.
// One version for every size: big holes, no spring (the user's choice: the spring was noise).

export const LOGO_VIEWBOX = '13 15 74 74';

const SHIFT = [7, 3.67]; // the whole mark, to centre it in the box
const PIVOT = [30.33, 54.67]; // the absorber's lower eye = the beam's first hole
const ANGLE = -45;
const L = 41.25; // eye to eye

const rect = (x, y, w, h, r = 0, cls) => ({ t: 'rect', x, y, w, h, r, cls });
const circle = (cx, cy, r) => ({ t: 'circle', cx, cy, r });

function parts() {
  // big holes: three in the brick, one at each end of the beam
  const brickHoles = [26.5, 43, 59.5].map((x) => circle(x, 25.5, 3.6));
  const beamHoles = [30.33, 46.83].map((x) => circle(x, 54.67, 3.6));
  return {
    gap: 2.6,
    brick: { fill: [rect(20, 19, 46, 13, 2)], studs: [rect(26, 13, 10, 6, 1.5, 's1'), rect(44, 13, 10, 6, 1.5, 's2')], holes: brickHoles },
    beam: { fill: [rect(23.83, 48.17, 29.5, 13, 6.5)], holes: beamHoles },
    // in the absorber's own axis: u from the lower eye (0) to the upper one (L)
    shock: {
      low: [circle(0, 0, 6.2), rect(4, -1.5, 15.8, 3)],
      up: [circle(L, 0, 6.2), rect(19.8, -4.8, 17.45, 9.6), rect(18.6, -5.6, 2.2, 11.2)],
      holes: [circle(0, 0, 3.1)],
      upHoles: [circle(L, 0, 3.1)],
    },
    tip: [[29.33, 63.67], [51.83, 63.67], [31.33, 83.67]],
  };
}

// ---- SVG markup

const shape = (s, attrs = '') => {
  const cls = s.cls ? ` class="zl-${s.cls}"` : '';
  if (s.t === 'circle') return `<circle${cls} cx="${s.cx}" cy="${s.cy}" r="${s.r}"${attrs}/>`;
  return `<rect${cls} x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}"${s.r ? ` rx="${s.r}"` : ''}${attrs}/>`;
};

/**
 * The inner SVG of the logo (put it in an <svg viewBox="LOGO_VIEWBOX"> with fill = the accent).
 * Classes for the animations: zl-all, zl-brick, zl-s1, zl-s2, zl-beam, zl-shock, zl-up, zl-tip.
 */
export function logoMarkup({ bg = '#07070c' } = {}) {
  const p = parts();
  // as style, not attributes: a CSS variable (var(--header-bg)) only works there
  const hole = (s) => shape(s, ` style="fill:${bg}"`);
  const gap = (list) => `<g style="fill:${bg};stroke:${bg}" stroke-width="${p.gap * 2}" stroke-linejoin="round">${list.map((s) => shape(s)).join('')}</g>`;
  const { shock } = p;
  return (
    `<g class="zl-all"><g transform="translate(${SHIFT})">` +
    `<g class="zl-brick">${p.brick.fill.map((s) => shape(s)).join('')}${p.brick.holes.map(hole).join('')}${p.brick.studs.map((s) => shape(s)).join('')}</g>` +
    `<g class="zl-beam">${p.beam.fill.map((s) => shape(s)).join('')}${p.beam.holes.map(hole).join('')}</g>` +
    `<g transform="translate(${PIVOT}) rotate(${ANGLE})"><g class="zl-shock">` +
    gap(shock.low) +
    `<g class="zl-up">${gap(shock.up)}</g>` +
    shock.low.map((s) => shape(s)).join('') +
    `<g class="zl-up">${shock.up.map((s) => shape(s)).join('')}${shock.upHoles.map(hole).join('')}</g>` +
    shock.holes.map(hole).join('') +
    `</g></g>` +
    `<polygon class="zl-tip" points="${p.tip.map((q) => q.join(',')).join(' ')}"/>` +
    `</g></g>`
  );
}

/** A whole <svg> element with the logo. */
export function logoSvg({ bg = '#07070c', cls = '', fill = 'currentColor' } = {}) {
  return `<svg${cls ? ` class="${cls}"` : ''} viewBox="${LOGO_VIEWBOX}" fill="${fill}" aria-hidden="true">${logoMarkup({ bg })}</svg>`;
}

// ---- shapes for the rasterizer: layers painted in order, each in 0..100 coordinates

const rotate = ([x, y], deg) => {
  const a = (deg * Math.PI) / 180;
  return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
};

/**
 * Layers, back to front: { fill: [shape], holes: [shape], gap } where a shape is
 * { t: 'rect', x, y, w, h, r } | { t: 'circle', cx, cy, r } | { t: 'poly', pts },
 * with `frame` = { tx, ty, rot } for shapes drawn in the absorber's axis. `gap` > 0: paint the
 * background this far around the layer first (it overlaps the layers behind).
 */
export function logoLayers() {
  const p = parts();
  const frame = { tx: PIVOT[0] + SHIFT[0], ty: PIVOT[1] + SHIFT[1], rot: ANGLE };
  const at = (list) => list.map((s) => ({ ...s, frame }));
  const moved = (list) => list.map((s) => (s.t === 'circle' ? { ...s, cx: s.cx + SHIFT[0], cy: s.cy + SHIFT[1] } : { ...s, x: s.x + SHIFT[0], y: s.y + SHIFT[1] }));
  const { shock } = p;
  return [
    { fill: moved([...p.brick.fill, ...p.brick.studs]), holes: moved(p.brick.holes), gap: 0 },
    { fill: moved(p.beam.fill), holes: moved(p.beam.holes), gap: 0 },
    { fill: at([...shock.low, ...shock.up]), holes: at([...shock.holes, ...shock.upHoles]), gap: p.gap },
    { fill: [{ t: 'poly', pts: p.tip.map(([x, y]) => [x + SHIFT[0], y + SHIFT[1]]) }], holes: [], gap: 0 },
  ];
}

/** A point of the 0..100 box in the frame of a shape (the absorber's axis). */
export function toFrame([x, y], frame) {
  if (!frame) return [x, y];
  return rotate([x - frame.tx, y - frame.ty], -frame.rot);
}

/**
 * The logo with real see-through holes and gaps (a mask), for still pictures on a background that
 * isn't flat: the YouTube banner, the blog covers, the link preview cards. `id` must be unique in
 * the document. Draws in the 0..100 box like logoMarkup.
 */
export function logoCutout({ id = 'zl-cut', fill = 'currentColor' } = {}) {
  return (
    `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">` +
    `<g fill="#fff" color="#fff">${logoMarkup({ bg: '#000' })}</g></mask>` +
    `<rect width="100" height="100" fill="${fill}" mask="url(#${id})"/>`
  );
}
