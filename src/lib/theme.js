// Neon theme: a near-black UI with one accent color the user picks.
// Each accent has two shades: the bright one for the dark theme (dark text on it)
// and a deep one for the light theme (white text on it, >= 4.5:1 on white).

export const ACCENTS = {
  lime: { dark: '#c6ff3d', light: '#3f6b00' },
  cyan: { dark: '#00e5ff', light: '#007a8a' },
  magenta: { dark: '#ff2e88', light: '#c2185b' },
  violet: { dark: '#b26bff', light: '#7c3aed' },
  amber: { dark: '#ffb000', light: '#946800' },
};
export const DEFAULT_ACCENT = 'lime';

// Surfaces and lines, kept in one place for canvases (Blockly, the simulator)
// that can't read CSS.
export const SURFACE = {
  dark: { page: '#07070c', panel: '#0d0d13', raised: '#14141c', line: '#23232e', lineStrong: '#33333f', text: '#ecebf5', muted: '#9a96b0' },
  light: { page: '#f3f3f6', panel: '#ffffff', raised: '#f7f7fa', line: '#dcdce4', lineStrong: '#c4c4cf', text: '#14141c', muted: '#5c5a6b' },
};

export function accentColor(id, dark) {
  const a = ACCENTS[id] ?? ACCENTS[DEFAULT_ACCENT];
  return dark ? a.dark : a.light;
}

/** "#c6ff3d", 0.5 → "rgba(198,255,61,0.5)" */
export function withAlpha(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** Puts the accent into CSS variables (Quasar's --q-primary and our own). */
export function applyTheme(id, dark, root = document.body) {
  const c = accentColor(id, dark);
  root.style.setProperty('--q-primary', c);
  root.style.setProperty('--accent', c);
  root.style.setProperty('--accent-soft', withAlpha(c, dark ? 0.16 : 0.12));
  root.style.setProperty('--accent-glow', withAlpha(c, dark ? 0.45 : 0));
  root.style.setProperty('--accent-bright', ACCENTS[id]?.dark ?? ACCENTS[DEFAULT_ACCENT].dark); // on the always-dark header
  root.dataset.accent = id in ACCENTS ? id : DEFAULT_ACCENT;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = SURFACE.dark.panel; // the header stays dark in both themes
}
