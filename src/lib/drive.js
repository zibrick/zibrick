// Joystick → left/right motor power ("arcade drive" mixing).

const clamp = (v) => Math.max(-1, Math.min(1, v));

/**
 * x, y: stick position in -1..1 (y > 0 = forward, x > 0 = right).
 * deadzone: radius around the centre that is ignored (0..1); outside it the
 *   output grows from 0, so small moves still give slow, precise driving.
 * robot.swapWhenReversing: swap sides when driving backwards, so the robot turns
 *   the way the stick points even when it reverses (Shooterbot-like models).
 * Returns motor powers for the left and right side, -100..100.
 */
export function joystickToMotors(x, y, robot, deadzone = 0.15) {
  x = clamp(x);
  y = clamp(y);
  const r = Math.hypot(x, y);
  if (r <= deadzone) return { left: 0, right: 0 };

  // rescale the distance from the dead zone edge to 0..1, keep the direction
  const k = Math.min(1, (r - deadzone) / (1 - deadzone)) / r;
  const fwd = y * k;
  const turn = x * k;

  // forward plus/minus turn, then shrink both so neither exceeds full power
  let left = fwd + turn;
  let right = fwd - turn;
  const over = Math.max(1, Math.abs(left), Math.abs(right));
  left = Math.round((left / over) * 100);
  right = Math.round((right / over) * 100);

  if (fwd < 0 && robot?.swapWhenReversing) [left, right] = [right, left];
  return { left: left || 0, right: right || 0 }; // no -0
}

// ---- cars: drive motors turn together, a steering motor turns the front wheels ----

/**
 * Joystick → car: speed (y) and steering (x), each −100..100, after the dead zone.
 * Steering keeps its direction when reversing, as in a real car.
 * sideDrive: a car can't turn on the spot, so the stick to the side (or near it) drives
 *   forward at half speed while steering; backward only when the stick clearly points down.
 * independent: x and y come from two sticks (throttle and steering): each axis has its own
 *   dead zone, and both can be at full at once.
 */
export function joystickToCar(x, y, deadzone = 0.15, { sideDrive = false, independent = false } = {}) {
  x = clamp(x);
  y = clamp(y);
  if (independent) {
    const axis = (v) => (Math.abs(v) <= deadzone ? 0 : (Math.sign(v) * (Math.abs(v) - deadzone)) / (1 - deadzone));
    return { speed: Math.round(axis(y) * 100) || 0, steer: Math.round(axis(x) * 100) || 0 };
  }
  const r = Math.hypot(x, y);
  if (r <= deadzone) return { speed: 0, steer: 0 };
  const k = Math.min(1, (r - deadzone) / (1 - deadzone)) / r;
  let fwd = y * k;
  if (sideDrive) {
    const t = y / r; // 1 up, 0 to the side, −1 down
    const m = r * k; // deflection after the dead zone, 0..1
    fwd = t >= -SIDE_BACK ? m * Math.max(t, SIDE_SPEED) : m * t;
  }
  return { speed: Math.round(fwd * 100) || 0, steer: Math.round(x * k * 100) || 0 };
}
const SIDE_SPEED = 0.5; // speed with the stick to the side, of the deflection
const SIDE_BACK = 0.35; // reverse when the stick points further down than this (of the deflection)

/**
 * Side powers of a tank-like command (blocks, macros) → car speed and steering, so that the
 * car turns the same way: a tank turns clockwise when left > right; a car turns clockwise
 * going forward with the wheels to the right, and backward with them to the left.
 * Turning on the spot (left = −right) becomes a full-lock turn going forward.
 */
export function tracksToCar(left, right) {
  const big = Math.max(Math.abs(left), Math.abs(right));
  if (!big) return { speed: 0, steer: 0 };
  let speed = (left + right) / 2;
  if (Math.abs(speed) < big / 4) speed = big;
  const steer = ((left - right) / (Math.abs(left) + Math.abs(right))) * 100 * Math.sign(speed);
  return { speed: Math.round(speed) || 0, steer: Math.round(steer) || 0 };
}
