// Colors of the remote's controls (the accent follows the theme).
export const CONTROL_COLORS = {
  accent: 'var(--q-primary)',
  red: '#ff5a6e',
  orange: '#ff9f40',
  yellow: '#ffd23f',
  green: '#3ddc84',
  blue: '#4aa8ff',
  violet: '#a77bff',
};

/** A key code as it is printed on the key: KeyQ → Q, ArrowUp → ↑, Digit1 → 1. */
export function keyName(code) {
  if (!code) return '';
  const arrows = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
  if (arrows[code]) return arrows[code];
  return code.replace(/^Key|^Digit|^Numpad/, '').replace(/Left$|Right$/, '');
}
