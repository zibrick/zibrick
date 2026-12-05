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
