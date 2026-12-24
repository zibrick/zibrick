// "My remote": a control panel for one's own build. Pure logic, no Vue (tested in Node).
//
// A scheme is a list of on-screen controls; each control drives one or more motors of any of
// the robots (1 = the main one, 2–4 = more robots, stores/fleet.js):
//
//   scheme  = { id, name, controls: [control] }
//   (before 1.9 each scheme had its own extra hubs: hubs: [{ key: 'h1', model }] and outputs with
//   hub 'main' / 'h1'…; cleanScheme turns them into robot numbers with planHubSlots)
//   control = { id, type, label, color, spring?, positions?, min?, max?, param?, keys?, pad?, outputs: [output] }
//     type 'slider'  position −1..1 along the slider, shown as a value in min..max (default −100..100);
//                    spring: back to the rest point when let go (0, or min if 0 is outside the range);
//                    horizontal; keys { plus, minus }; pad { axis, invert }
//                    outputs get value / max(|min|, |max|): the far end is full power or angle
//          'button'  value 1 while held, else 0;                    keys { key };       pad { button }
//          'toggle'  each press switches between 0 and 1;           keys { key };       pad { button }
//          'cycle'   each press goes to the next of `positions`:     keys { key };       pad { button }
//                    numbers in −100..100, percent of the output's power or angle
//          'program' each press runs the saved program `program` (by name) on the main brick,
//                    a press while it runs stops it; no outputs (the program drives the motors)
//          'tilt'    shows how robot `robot` (1..4) leans: its hub's tilt sensor (feature imu) as a
//                    horizon with roll and pitch; no outputs, keys or gamepad
//   param   a name: a program reads the control's value with the block "remote value" (paramValue)
//   output  = { hub: robot 1..4, port, mode, dir: 1 | -1, power: 0..100, angle: degrees, ramp: seconds to full power }
//     mode 'speed'  power = value × power
//          'angle'  go to value × angle degrees from zero, and hold there (motors with rotation sensors)
//          'step'   turn by `angle` degrees on every press (button, toggle and cycle; tacho)
//
// The runner turns control values into commands, sends only what changed, and stops everything
// on stop(). It talks to robots through `clientOf(robot)`, which returns the robot's client (the
// same client contract as the main brick: setMotor, getOutputState, stopAllMotors).

export const CONTROL_TYPES = ['slider', 'button', 'toggle', 'cycle', 'program', 'tilt'];
/** Types that only show something: nothing to press, nothing to drive. */
export const DISPLAY_TYPES = ['tilt'];
export const MODES = ['speed', 'angle', 'step'];
/** Modes that need a motor with a rotation sensor. */
export const TACHO_MODES = ['angle', 'step'];
export const COLORS = ['accent', 'red', 'orange', 'yellow', 'green', 'blue', 'violet'];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
let seq = 0;
export const newId = (p = 'c') => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

const finite = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d);
/** The step a slider's value is rounded to: finer for small ranges. */
export function sliderStep(c) {
  const span = c.max - c.min;
  return span <= 2 ? 0.01 : span <= 20 ? 0.1 : 1;
}
/** A slider position (−1..1) as its value in min..max. */
export function sliderValue(c, pos) {
  const v = c.min + ((clamp(pos, -1, 1) + 1) / 2) * (c.max - c.min);
  const step = sliderStep(c);
  return Math.round(Math.round(v / step) * step * 100) / 100;
}
/** Where a slider springs back to: value 0, or its min when 0 is outside the range. */
export function restPos(c) {
  if (c.min > 0 || c.max < 0) return -1;
  return Math.round(((-c.min / (c.max - c.min)) * 2 - 1) * 1000) / 1000;
}
/** A gamepad stick (−1..1, 0 in the middle) as a slider position: the middle is the rest point. */
export function stickToPos(c, v) {
  const r = restPos(c);
  return v >= 0 ? r + v * (1 - r) : r + v * (r + 1);
}

/** An output with every field set. */
export function output(o = {}) {
  return { hub: 1, port: 0, mode: 'speed', dir: 1, power: 100, angle: 90, ramp: 0, ...o };
}

/** A control with every field set (an older or imported one gets the missing defaults). */
export function control(c = {}) {
  const type = CONTROL_TYPES.includes(c.type) ? c.type : 'slider';
  return {
    id: c.id ?? newId(),
    type,
    label: c.label ?? '',
    color: COLORS.includes(c.color) ? c.color : 'accent',
    spring: c.spring ?? true,
    horizontal: !!c.horizontal,
    ...sliderRange(c),
    param: typeof c.param === 'string' ? c.param.trim().slice(0, 30) : '',
    positions: Array.isArray(c.positions) && c.positions.length ? c.positions.map((p) => clamp(Number(p) || 0, -100, 100)) : [0, 100],
    keys: { ...(c.keys ?? {}) },
    pad: c.pad ? { ...c.pad } : null,
    program: typeof c.program === 'string' ? c.program.slice(0, 100) : '',
    robot: Number.isInteger(c.robot) && c.robot >= 1 && c.robot <= MAX_ROBOTS ? c.robot : 1,
    outputs: type === 'program' || DISPLAY_TYPES.includes(type) ? [] : (c.outputs ?? []).map(output),
  };
}

function sliderRange(c) {
  const min = clamp(finite(c.min, -100), -100000, 100000);
  const max = clamp(finite(c.max, 100), -100000, 100000);
  return min < max ? { min, max } : { min: -100, max: 100 };
}

/** A new scheme: one slider for each motor port of the main brick. */
export function newScheme(name, motorPorts = []) {
  return {
    id: newId('s'),
    name,
    controls: motorPorts.map((p, port) => control({ label: p, outputs: [output({ port })] })),
  };
}

export const MAX_ROBOTS = 4;

/** The extra hubs a scheme from before 1.9 had: [{ key: 'h1', model }]. */
export function legacyHubs(s) {
  return (Array.isArray(s?.hubs) ? s.hubs : [])
    .filter((h) => h && /^h\d+$/.test(h.key) && typeof h.model === 'string')
    .map((h) => ({ key: h.key, model: h.model }));
}

/**
 * Which robot each old extra hub becomes. `robots` = [{ slot, model }] there are now (robot 1
 * included). A hub goes to a robot of the same model this scheme doesn't use yet, else to a
 * new robot while there is room (at most `max`); else it is left out (null: its outputs go).
 * Returns { slots: { h1: 2, … }, added: [{ slot, model }] }.
 */
export function planHubSlots(hubs, robots, max = MAX_ROBOTS) {
  const all = robots.map((r) => ({ ...r }));
  const used = new Set([1]); // 'main' is robot 1
  const slots = {};
  const added = [];
  for (const h of hubs) {
    let r = all.find((x) => x.model === h.model && !used.has(x.slot));
    if (!r) {
      const free = Array.from({ length: max }, (_, i) => i + 1).find((n) => !all.some((x) => x.slot === n));
      if (free) {
        r = { slot: free, model: h.model };
        all.push(r);
        added.push(r);
      }
    }
    slots[h.key] = r?.slot ?? null;
    if (r) used.add(r.slot);
  }
  return { slots, added };
}

/**
 * Check and complete a scheme from a file or an older version; throws on garbage.
 * `slots`: for a scheme from before 1.9, its hubs' robots (planHubSlots(...).slots).
 */
export function cleanScheme(s, { slots = {} } = {}) {
  if (!s || typeof s !== 'object' || !Array.isArray(s.controls)) throw new Error('not a remote scheme');
  const robotOf = (hub) => {
    if (hub === 'main' || hub == null) return 1;
    if (typeof hub === 'string') return slots[hub] ?? null;
    return Number.isInteger(hub) && hub >= 1 && hub <= MAX_ROBOTS ? hub : null;
  };
  return {
    id: typeof s.id === 'string' ? s.id : newId('s'),
    name: String(s.name ?? '').slice(0, 60),
    controls: s.controls.slice(0, 64).map((c) => {
      const k = control(c);
      k.label = String(k.label).slice(0, 30);
      k.outputs = k.outputs
        .map((o) => ({ ...o, hub: robotOf(o.hub) }))
        .filter((o) => o.hub != null && Number.isInteger(o.port) && o.port >= 0 && o.port < 16)
        .map((o) => ({
          ...o,
          mode: MODES.includes(o.mode) ? o.mode : 'speed',
          dir: o.dir < 0 ? -1 : 1,
          power: clamp(Number(o.power) || 0, 0, 100),
          angle: clamp(Number(o.angle) || 0, -3600, 3600),
          ramp: clamp(Number(o.ramp) || 0, 0, 10),
        }));
      return k;
    }),
  };
}


/** A gamepad axis or a slider: a dead zone around the middle, then a softer start ('soft'). */
export function shape(v, { deadzone = 0.1, curve = 'linear' } = {}) {
  const a = Math.abs(v);
  if (a <= deadzone) return 0;
  let k = (a - deadzone) / (1 - deadzone);
  if (curve === 'soft') k = k * k;
  return Math.sign(v) * clamp(k, 0, 1);
}

/** What one output should do for a control value: { power } or { angle } or null (step: see press). */
export function target(c, o, value) {
  let raw = value;
  if (c.type === 'cycle') raw = value / 100;
  else if (c.type === 'slider') raw = sliderValue(c, value) / Math.max(Math.abs(c.min), Math.abs(c.max));
  if (o.mode === 'speed') return { power: Math.round(clamp(raw, -1, 1) * o.power * o.dir) };
  if (o.mode === 'angle') return { angle: Math.round(raw * o.angle * o.dir) };
  return null;
}

/**
 * The live state of a scheme: control values in, motor commands out.
 * `clientOf(hub)` → client or null; `canTacho(hub)` → does that hub have rotation sensors.
 */
export class ControlsRunner {
  constructor({ clientOf, canTacho = () => true, onError = () => {}, now = () => performance.now() }) {
    this.clientOf = clientOf;
    this.canTacho = canTacho;
    this.onError = onError;
    this.now = now;
    this.scheme = null;
    this.values = Object.create(null); // control id → value (ids come from files: no prototype keys)
    this.sent = new Map(); // 'hub:port' → last command sent
    this.ramped = new Map(); // 'hub:port' → current power on the way to the target
    this.lastTick = null;
    this.zero = new Map(); // 'hub:port' → motor position that counts as 0 for 'angle'
    this.busy = new Set(); // 'hub:port' with a command on the way: skip, the next tick sends the newest
    // after stop() nothing moves until a control is touched again (a held key or a servo slider
    // must not start a motor right after Stop)
    this.stopped = false;
  }

  setScheme(scheme) {
    this.scheme = scheme;
    this.values = Object.create(null);
    this.sent.clear();
    this.ramped.clear();
  }

  /** The position of a slider or the value of a held button. */
  set(id, value) {
    if (value !== this.value(id)) this.stopped = false;
    this.values[id] = value;
  }

  /** A press of a button, toggle or cycle control (on the screen, a key, a gamepad button). */
  press(id) {
    const c = this.scheme?.controls.find((k) => k.id === id);
    if (!c) return;
    this.stopped = false;
    if (c.type === 'toggle') this.values[id] = this.values[id] ? 0 : 1;
    else if (c.type === 'cycle') {
      const i = (c.positions.indexOf(this.values[id] ?? c.positions[0]) + 1) % c.positions.length;
      this.values[id] = c.positions[i];
    } else if (c.type === 'button') this.values[id] = 1;
    for (const o of c.outputs) if (o.mode === 'step') this.step(o);
  }

  /** A button let go. */
  release(id) {
    const c = this.scheme?.controls.find((k) => k.id === id);
    if (c?.type === 'button') this.values[id] = 0;
  }

  value(id) {
    const c = this.scheme?.controls.find((k) => k.id === id);
    return this.values[id] ?? (c?.type === 'cycle' ? c.positions[0] : c?.type === 'slider' ? restPos(c) : 0);
  }

  /** What a program reads for a parameter: a slider's value in min..max, a cycle's position, 1/0 for buttons and switches; null if no control has that name. */
  paramValue(name) {
    const c = this.scheme?.controls.find((k) => k.param && k.param === name);
    if (!c) return null;
    const v = this.value(c.id);
    return c.type === 'slider' ? sliderValue(c, v) : v;
  }

  async step(o) {
    const n = this.clientOf(o.hub);
    if (!n || !this.canTacho(o.hub)) return;
    const deg = o.angle * o.dir;
    if (!deg) return;
    try {
      await n.setMotor(o.port, Math.sign(deg) * (o.power || 50), Math.abs(deg), { hold: true });
    } catch (e) {
      this.onError(e);
    }
  }

  /** Make the motor's present position its 0 for 'angle' outputs. */
  async setZero(hub, port) {
    const n = this.clientOf(hub);
    if (!n?.getOutputState) return;
    this.zero.set(`${hub}:${port}`, (await n.getOutputState(port)).rotationCount);
    this.sent.delete(`${hub}:${port}`);
  }

  /** Work out every motor's command and send what changed. Call every ~50 ms. */
  tick() {
    if (!this.scheme || this.stopped) return [];
    const t = this.now();
    const dt = this.lastTick == null ? 0.05 : Math.min(0.2, (t - this.lastTick) / 1000);
    this.lastTick = t;
    // several controls may drive one motor: the strongest speed wins, the last angle wins
    const want = new Map();
    for (const c of this.scheme.controls) {
      if (c.type === 'program' || DISPLAY_TYPES.includes(c.type)) continue;
      const v = this.value(c.id);
      for (const o of c.outputs) {
        const cmd = target(c, o, v);
        if (!cmd) continue;
        const key = `${o.hub}:${o.port}`;
        const prev = want.get(key);
        if (cmd.angle != null) {
          if (!this.canTacho(o.hub)) continue;
          if (!prev || v) want.set(key, { ...cmd, o });
        } else if (!prev || (prev.power != null && Math.abs(cmd.power) > Math.abs(prev.power))) want.set(key, { ...cmd, o });
      }
    }
    const out = [];
    for (const [key, w] of want) {
      let cmd = w;
      if (w.power != null && w.o.ramp > 0) {
        const cur = this.ramped.get(key) ?? 0;
        const stepMax = (100 / w.o.ramp) * dt;
        // kept unrounded: rounding every step would stall a slow ramp (a step under 0.5 rounds back)
        const next = cur + clamp(w.power - cur, -stepMax, stepMax);
        this.ramped.set(key, next);
        cmd = { ...w, power: Math.round(next) || 0 };
      } else if (w.power != null) this.ramped.set(key, w.power);
      const last = this.sent.get(key);
      if (cmd.power != null && last?.power === cmd.power) continue;
      if (cmd.angle != null && last?.angle != null && Math.abs(last.angle - cmd.angle) < 3) continue;
      if (this.busy.has(key)) continue;
      this.sent.set(key, cmd.power != null ? { power: cmd.power } : { angle: cmd.angle });
      out.push({ key, hub: w.o.hub, port: w.o.port, ...(cmd.power != null ? { power: cmd.power } : { angle: cmd.angle, speed: w.o.power || 50 }) });
    }
    for (const c of out) this.send(c);
    return out;
  }

  async send(c) {
    const n = this.clientOf(c.hub);
    if (!n) return;
    this.busy.add(c.key);
    try {
      if (c.power != null) await n.setMotor(c.port, c.power);
      else {
        const pos = (await n.getOutputState(c.port)).rotationCount;
        if (!this.zero.has(c.key)) this.zero.set(c.key, pos);
        const d = Math.round(this.zero.get(c.key) + c.angle - pos);
        if (Math.abs(d) >= 2) await n.setMotor(c.port, Math.sign(d) * c.speed, Math.abs(d), { hold: true });
      }
    } catch (e) {
      this.sent.delete(c.key); // try again next tick
      this.onError(e);
    } finally {
      this.busy.delete(c.key);
    }
  }

  /** Everything off: values to 0, every used hub's motors stopped. */
  async stop() {
    // a cycle that sets speeds goes back to its first position; one that sets angles (a gearbox) stays
    for (const c of this.scheme?.controls ?? []) {
      if (c.type === 'slider') this.values[c.id] = restPos(c);
      else if (c.type !== 'cycle') this.values[c.id] = 0;
      else if (c.outputs.some((o) => o.mode === 'speed')) this.values[c.id] = c.positions[0];
    }
    this.stopped = true;
    this.sent.clear();
    this.ramped.clear();
    const hubs = new Set((this.scheme?.controls ?? []).flatMap((c) => c.outputs.map((o) => o.hub)));
    await Promise.all([...hubs].map((h) => this.clientOf(h)?.stopAllMotors().catch((e) => this.onError(e))));
  }

  /** A hub went away: forget what was sent to it (it starts at 0 when it is back). */
  forgetHub(hub) {
    for (const key of [...this.sent.keys()]) if (key.startsWith(`${hub}:`)) this.sent.delete(key);
    for (const key of [...this.zero.keys()]) if (key.startsWith(`${hub}:`)) this.zero.delete(key);
    for (const key of [...this.ramped.keys()]) if (key.startsWith(`${hub}:`)) this.ramped.delete(key);
  }
}
