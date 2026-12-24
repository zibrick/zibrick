// Gamepad buttons → driving actions. The default follows the browser's standard mapping
// (w3.org/TR/gamepad, the same on PlayStation and Xbox pads); the user can reassign any action
// to any button (stores/drive.js settings.gamepadMap: { action: button index | null }).

/** Actions in the order the mapping window lists them; `analog`: the button's value is used (triggers). */
export const PAD_ACTIONS = [
  { id: 'gas', analog: true },
  { id: 'reverse', analog: true },
  { id: 'up' },
  { id: 'down' },
  { id: 'left' },
  { id: 'right' },
  { id: 'action' },
  { id: 'actionLong' },
  { id: 'horn' },
  { id: 'stop' },
];

export const DEFAULT_PAD_MAP = { gas: 7, reverse: 6, up: 12, down: 13, left: 14, right: 15, action: 0, actionLong: 1, horn: 2, stop: 3 };

/** The stick that drives: 'left' (axes 0, 1) or 'right' (axes 2, 3). */
export const DEFAULT_PAD_STICK = 'left';

/** The saved mapping over the default: a missing action keeps its default button, null = none. */
export function padMap(saved) {
  return { ...DEFAULT_PAD_MAP, ...(saved ?? {}) };
}

/**
 * `map` with `action` on `button`. One button, one action: an action that had this button gets
 * the old button of `action` instead (they swap), so Stop never silently loses its button.
 */
export function assignButton(map, action, button) {
  const out = { ...map };
  for (const k of Object.keys(out)) if (k !== action && out[k] === button) out[k] = map[action] ?? null;
  out[action] = button;
  return out;
}

/**
 * Which pad it is, by the browser's id (vendor 045e Microsoft, 054c Sony, 057e Nintendo): 'sony' | 'nintendo' | 'xbox'
 * (Xbox and everything else in the standard mapping), or 'other' when the browser doesn't know the
 * pad's layout (`standard` false: Gamepad.mapping isn't "standard", the buttons are just numbered).
 */
export function padFamily(id, standard = true) {
  if (!standard) return 'other';
  if (/045e|xbox|xinput/i.test(id ?? '')) return 'xbox'; // before Sony: "Xbox Wireless Controller"
  if (/054c|playstation|dualshock|dualsense|wireless controller/i.test(id ?? '')) return 'sony';
  if (/057e|nintendo|pro controller|joy-con/i.test(id ?? '')) return 'nintendo';
  return 'xbox';
}

// the label on each button of the standard mapping; Nintendo has B at the bottom and A on the right
const NAMES = {
  sony: ['✕', '◯', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Share', 'Options', 'L3', 'R3', '↑', '↓', '←', '→', 'PS', 'Touchpad'],
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', '↑', '↓', '←', '→', 'Xbox'],
  nintendo: ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', '−', '+', 'LS', 'RS', '↑', '↓', '←', '→', 'Home', 'Capture'],
  other: [],
};

/** The name printed on button `i` of the pad `id`; buttons of unknown pads are numbered. */
export function buttonName(i, id, standard = true) {
  if (i == null) return '—';
  return NAMES[padFamily(id, standard)][i] ?? `#${i + 1}`;
}

const TRIGGER = 0.05;
const BRAKE_KEEP_MS = 400; // the way the triggers drove is forgotten after this long with both released

/**
 * The triggers as in a car: the gas trigger drives, the other one brakes while the robot was just
 * driving the other way (y = 0), and drives that way when pressed from rest or again after a
 * short pause. Both are analog: half pressed, half speed. `mem` keeps the way between readings
 * ({ dir, idleSince }); `now` in ms.
 */
export function triggerDrive(gas, rev, mem, now) {
  const g = gas > TRIGGER;
  const r = rev > TRIGGER;
  if (!g && !r) {
    mem.idleSince ??= now;
    if (now - mem.idleSince > BRAKE_KEEP_MS) mem.dir = 0;
    return null;
  }
  mem.idleSince = null;
  const want = g && !r ? 1 : r && !g ? -1 : Math.sign(gas - rev);
  if (!mem.dir) mem.dir = want;
  // the opposite trigger (or both): the brake
  if (want !== mem.dir) return 0;
  return mem.dir > 0 ? gas : -rev;
}

/**
 * One gamepad reading → { x, y, pressed: [action ids held] } with the mapping applied.
 * `pad`: { axes, buttons: [{ pressed, value }] }. `mem`: the triggers' memory (triggerDrive),
 * one object per pad; without it the triggers just add up (gas − reverse).
 */
export function readPadState(pad, map, stick = DEFAULT_PAD_STICK, mem = null, now = performance.now()) {
  const b = (action) => (map[action] == null ? null : pad.buttons[map[action]]);
  const value = (action) => b(action)?.value ?? (b(action)?.pressed ? 1 : 0);
  const held = (action) => !!b(action)?.pressed;
  const ax = stick === 'right' ? 2 : 0;
  let x = pad.axes[ax] ?? 0;
  let y = -(pad.axes[ax + 1] ?? 0);
  const gas = value('gas');
  const rev = value('reverse');
  if (mem) {
    const ty = triggerDrive(gas, rev, mem, now);
    if (ty != null) y = ty;
  } else if (gas > TRIGGER || rev > TRIGGER) y = gas - rev;
  if (held('up')) y = 1;
  if (held('down')) y = -1;
  if (held('left')) x = -1;
  if (held('right')) x = 1;
  return {
    x: Math.abs(x) < 0.08 ? 0 : x,
    y: Math.abs(y) < 0.08 ? 0 : y,
    pressed: ['action', 'actionLong', 'horn', 'stop'].filter(held),
  };
}
