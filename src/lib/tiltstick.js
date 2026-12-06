// A tilted controller (LEGO Mario, micro:bit) → joystick position. The position at connect
// (or "calibrate") is the middle; the two axes that are level then become x and y, so it
// works however the controller is held. `swap` / `flipX` / `flipY` fix the directions.
export const FULL_TILT = 0.5; // g: about 30° to the side = full speed

export function tiltToStick(g, ref, { swap = false, flipX = false, flipY = false } = {}) {
  if (!g || !ref) return { x: 0, y: 0 };
  const axes = ['x', 'y', 'z'];
  const down = axes.reduce((a, b) => (Math.abs(ref[b]) > Math.abs(ref[a]) ? b : a));
  let [ax, ay] = axes.filter((a) => a !== down);
  if (swap) [ax, ay] = [ay, ax];
  const clamp = (v) => Math.max(-1, Math.min(1, v));
  let x = clamp((g[ax] - ref[ax]) / FULL_TILT);
  let y = clamp((g[ay] - ref[ay]) / FULL_TILT);
  if (flipX) x = -x;
  if (flipY) y = -y;
  return { x, y };
}
