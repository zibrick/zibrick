// "Repeat after me": a drive with the joystick, recorded, becomes a program of picture tiles.
// The drive store's output is sampled while recording ({ t ms, left, right } — for a car
// left = speed and right = steering); runs of the same move become forward / back / left /
// right tiles. Distances are estimated from the motor power (no encoders needed, so it works
// on every model): ROT_PER_SEC wheel turns per second at full power.

export const ROT_PER_SEC = 2.5; // NXT / Powered Up motors at 100 %: about 150 rpm
const IDLE = 12; // below this power the robot stands
const MIN_MS = 250; // shorter moves are jitter

/** what the robot is doing in one sample: 'idle' | 'forward' | 'back' | 'left' | 'right' */
export function classify({ left, right }, isCar) {
  if (isCar) {
    if (Math.abs(left) < IDLE) return 'idle';
    if (Math.abs(right) >= 35) return right * Math.sign(left) < 0 ? 'left' : 'right';
    return left > 0 ? 'forward' : 'back';
  }
  const max = Math.max(Math.abs(left), Math.abs(right));
  if (max < IDLE) return 'idle';
  if (Math.sign(left) === Math.sign(right) && Math.abs(left - right) < max * 0.5) return left > 0 ? 'forward' : 'back';
  return left > right ? 'right' : 'left';
}

const speedLevel = (pct) => (pct <= 40 ? 1 : pct <= 80 ? 2 : 3);

/**
 * samples: [{ t, left, right }] or [{ t, event: 'action' }]; robot: { wheel, axle, turnRadius }.
 * → a row of tiles: [{ type, ...params }] (makeTile shape without ids)
 */
export function recordingToTiles(samples, { robot = {}, isCar = false } = {}) {
  const wheel = robot.wheel ?? 5.6;
  const axle = robot.axle ?? 11.5;
  const turnRadius = robot.turnRadius ?? 40;
  const cm = (pct, ms) => (Math.abs(pct) / 100) * ROT_PER_SEC * (ms / 1000) * Math.PI * wheel;

  // runs of the same move
  const runs = [];
  // the time of the next drive sample after each sample (events in between don't count)
  const nextT = new Array(samples.length);
  for (let i = samples.length - 1, t = null; i >= 0; i--) {
    nextT[i] = t;
    if (!samples[i].event) t = samples[i].t;
  }
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (s.event) {
      runs.push({ kind: s.event });
      continue;
    }
    const dt = nextT[i] != null ? nextT[i] - s.t : 100;
    const kind = classify(s, isCar);
    let run = runs[runs.length - 1];
    if (!run || run.kind !== kind) runs.push((run = { kind, ms: 0, dist: 0, angle: 0, power: 0 }));
    run.ms += dt;
    if (kind === 'idle') continue;
    if (isCar) {
      const d = cm(s.left, dt);
      run.dist += d;
      run.angle += ((d * Math.min(1, Math.abs(s.right) / 100)) / turnRadius) * (180 / Math.PI);
      run.power += Math.abs(s.left) * dt;
    } else {
      const dl = cm(s.left, dt) * Math.sign(s.left);
      const dr = cm(s.right, dt) * Math.sign(s.right);
      run.dist += Math.abs(dl + dr) / 2;
      run.angle += (Math.abs(dl - dr) / axle) * (180 / Math.PI);
      run.power += Math.max(Math.abs(s.left), Math.abs(s.right)) * dt;
    }
  }

  const row = [];
  for (const r of runs) {
    if (r.kind === 'action') row.push({ type: 'action' });
    if (!['forward', 'back', 'left', 'right'].includes(r.kind) || r.ms < MIN_MS) continue;
    if (r.kind === 'forward' || r.kind === 'back') {
      let turns = Math.round(r.dist / (Math.PI * wheel));
      if (turns < 1) turns = r.dist > Math.PI * wheel * 0.3 ? 1 : 0;
      const speed = speedLevel(r.power / r.ms);
      for (; turns > 0; turns -= 5) row.push({ type: r.kind, speed, secs: Math.min(5, turns) });
    } else {
      let n = Math.round(r.angle / 90);
      if (n < 1 && r.angle > 30) n = 1;
      for (; n > 0; n -= 4) row.push({ type: r.kind, n: Math.min(4, n) }); // a tile turns 4 quarters at most
    }
  }
  // merge neighbours of the same kind (e.g. a turn split by a short pause)
  const merged = [];
  for (const t of row) {
    const last = merged[merged.length - 1];
    if (last && last.type === t.type && (t.type === 'left' || t.type === 'right') && last.n + t.n <= 4) last.n += t.n;
    else merged.push({ ...t });
  }
  return merged;
}
