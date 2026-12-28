// Virtual NXT brick speaking LCP, used as a transport. Lets you try the app
// and block programs without hardware, and is used by the tests.
//
// Simulates: motors with tacho counts, differential-drive robot pose on a
// 2D field with walls (for the ultrasonic sensor), a dark line (for the light
// sensor), touch bumper, file system, mailboxes, battery.
import { CMD, REPLY, MODULE, BUTTON } from './nxt.js';
import { Lcd } from './lcd.js';
import { t } from '../i18n/index.js';
import { RxeVm, OUT, IN, SYS } from './rxe.js';

const enc = (s, size) => {
  const out = new Uint8Array(size);
  for (let i = 0; i < Math.min(s.length, size - 1); i++) out[i] = s.charCodeAt(i);
  return out;
};
const dec = (b, off, size) => {
  let s = '';
  for (let i = off; i < off + size && b[i]; i++) s += String.fromCharCode(b[i]);
  return s;
};

import { colorAt, obstaclesOf, REFLECT } from './fieldMap.js';
export const FIELD = { w: 300, h: 200 }; // cm
const RPM_AT_100 = 160; // NXT motor ≈ 160–170 rpm unloaded
const WHEEL_D = 5.6; // cm
const AXLE = 11.5; // cm, Tribot-like
const MECANUM_SIDE = 0.8; // rollers slip: sideways goes a bit slower than forward
// Obstacles on the field (crates, cm rectangles { x, y, w, h }), shared by every simulated
// brick: missions (lib/missions.js) put them here. The robot can't drive through them and the
// ultrasonic sensor sees them.
// obstacles: crates of a mission; beacon: the EV3 IR beacon (shown while a simulated IR sensor is
// plugged in), on a channel, with the buttons held on it (the simulator's own remote)
// field: the user's own field (lib/fieldMap.js, null = the standard oval); a mission plays on the
// standard field (fieldOff)
export const WORLD = { obstacles: [], beacon: { x: 255, y: 45, channel: 1, on: false, buttons: [] }, field: null, fieldOff: false };
/** The field the robots drive on now (null = standard). */
export const activeField = () => (WORLD.fieldOff ? null : WORLD.field);
/** Mission crates and the field's walls and crates. */
const allObstacles = () => [...WORLD.obstacles, ...obstaclesOf(activeField())];
const ROBOT_R = 9; // the robot as a circle, cm
const hitsObstacle = (x, y) =>
  allObstacles().some((o) => Math.hypot(x - Math.max(o.x, Math.min(o.x + o.w, x)), y - Math.max(o.y, Math.min(o.y + o.h, y))) < ROBOT_R);

// The robots on the field: robot number (stores/fleet.js) → its SimBrick. Every simulated hub of a
// robot moves that robot's body; the robots bump into each other and ultrasonic sensors see them.
export const FIELD_ROBOTS = new Map();
// where each robot starts (and goes back to on "reset"), facing right
export const START = { 1: { x: 60, y: 100 }, 2: { x: 60, y: 160 }, 3: { x: 60, y: 40 }, 4: { x: 150, y: 100 } };

/**
 * Robot `robot`'s body on the field, with at least `motors` motors: a hub with more motors
 * than the body had gets a new body in the same place.
 */
export function fieldBrick(robot = 1, motors = 3) {
  const old = FIELD_ROBOTS.get(robot);
  if (old && old.motors.length >= motors) return old;
  const b = new SimBrick({ motors, robot });
  if (old) {
    old.stop();
    Object.assign(b.robot, old.robot);
  }
  FIELD_ROBOTS.set(robot, b);
  return b;
}
/** Take every robot off the field (tests, a fresh start). */
export function clearField() {
  for (const b of FIELD_ROBOTS.values()) b.stop();
  FIELD_ROBOTS.clear();
}
export const STEER_STOP = 110; // a simulated car's steering turns this far each way, motor degrees

const SIM_MENU = ['My Files', 'NXT Program', 'View', 'Settings', 'Try Me'];

export class SimBrick {
  constructor({ motors = 3, robot = 1 } = {}) {
    this.name = 'SimNXT';
    this.number = robot; // which robot of the field (FIELD_ROBOTS)
    this.running = false; // connected: on the field, other robots bump into it
    // angle: where the motor really is (the counters above can be reset), for the steering stops
    this.motors = Array.from({ length: motors }, () => ({ power: 0, mode: 0, reg: 0, turn: 0, run: 0, limit: 0, tacho: 0, block: 0, rot: 0, angle: 0 }));
    this.inputs = [0, 1, 2, 3].map(() => ({ type: 0, mode: 0, count: 0, last: 0 }));
    this.robot = { ...(START[robot] ?? START[1]), heading: 0, trail: [] }; // heading in radians, 0 = +x
    // motor ports used as wheels; a car also has `steer` (port), `dirSteer` and `turnRadius` (cm)
    this.drive = { left: 1, right: 2, dirLeft: 1, dirRight: 1 };
    this.files = new Map([
      ['Demo.rxe', new Uint8Array(1200)],
      ['Hello.rso', new Uint8Array(3000)],
      ['! Click.rso', new Uint8Array(400)],
    ]);
    this.handles = new Map();
    this.nextHandle = 1;
    this.inbox = Array.from({ length: 20 }, () => []);
    this.program = null;
    this.battery = 8200;
    this.lsBuf = [[], [], [], []];
    // what is physically plugged in (like the 9797 set): only port 4 answers on I2C
    this.i2cPort = 3;
    this.soundLevel = 5;
    this.tones = []; // for UIs that want to show what played
    // the screen: the menu (left / right / enter / exit move through it), or what a program draws,
    // or what was written over it through the display's IO map (until a button is pressed)
    this.menu = { item: 0, file: null };
    this.plcd = new Lcd();
    this.written = null;
    this.onchange = null;
    this._last = performance.now();
    this._timer = null;
  }

  start() {
    clearInterval(this._timer);
    this.running = true;
    this._last = performance.now();
    this._timer = setInterval(() => this.step(), 20);
  }
  stop() {
    clearInterval(this._timer);
    this.running = false;
    this.endProgram();
  }

  // ---------- physics ----------
  step() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this._last) / 1000);
    this._last = now;
    const degPerSec = (p) => (p / 100) * RPM_AT_100 * 6;
    for (const m of this.motors) {
      m.moved = 0;
      if (!m.run || !m.power) continue;
      let d = degPerSec(m.power) * dt;
      if (m.limit) {
        const left = m.limit - Math.abs(m.tacho);
        if (left <= Math.abs(d)) {
          d = Math.sign(d) * left;
          m.run = 0;
          m.power = 0;
        }
      }
      // a car's steering stops at the ends: the motor stalls there
      if (this.motors.indexOf(m) === this.drive.steer && Math.abs(m.angle + d) > STEER_STOP) {
        d = Math.sign(d) * STEER_STOP - m.angle;
        if (m.limit) Object.assign(m, { run: 0, power: 0 }); // a turn by degrees gives up
      }
      m.angle += d;
      m.tacho += d;
      m.block += d;
      m.rot += d;
      m.moved = d; // what the wheel really turned this step (a limit may cut it short)
    }
    // differential drive from wheel motors
    const L = this.motors[this.drive.left];
    const R = this.motors[this.drive.right];
    // the chosen robot's wheels, so turns by angle come out right in the simulator too
    const cmPerDeg = (Math.PI * (this.drive.wheel || WHEEL_D)) / 360;
    let sl = (L?.moved ?? 0) * this.drive.dirLeft * cmPerDeg;
    let sr = (R?.moved ?? 0) * this.drive.dirRight * cmPerDeg;
    const r = this.robot;
    const car = this.drive.steer != null;
    // mecanum wheels (X rollers): the front-left + rear-right pair against the other one moves sideways
    let side = 0;
    if (this.drive.leftRear != null && this.drive.rightRear != null) {
      const fl = sl;
      const fr = sr;
      const rl = (this.motors[this.drive.leftRear]?.moved ?? 0) * this.drive.dirLeft * cmPerDeg;
      const rr = (this.motors[this.drive.rightRear]?.moved ?? 0) * this.drive.dirRight * cmPerDeg;
      sl = (fl + rl) / 2;
      sr = (fr + rr) / 2;
      side = ((fl - fr - rl + rr) / 4) * MECANUM_SIDE;
    }
    const ds = car && this.drive.left === this.drive.right ? sl : (sl + sr) / 2;
    if (car) r.heading += (ds * this.steerFraction()) / (this.drive.turnRadius || 40); // full lock = the smallest circle
    else r.heading += (sl - sr) / (this.drive.axle || AXLE); // positive = clockwise on screen (y down)
    // sideways: to the right of the heading (y points down, so +90° is the robot's right)
    let nx = r.x + ds * Math.cos(r.heading) - side * Math.sin(r.heading);
    let ny = r.y + ds * Math.sin(r.heading) + side * Math.cos(r.heading);
    // a crate, or another robot it isn't already pulling away from
    const intoRobot = this._closer(nx, ny);
    if (hitsObstacle(nx, ny) || intoRobot) {
      nx = r.x;
      ny = r.y;
      this.bumped = true;
    } else this.bumped = nx < 8 || ny < 8 || nx > FIELD.w - 8 || ny > FIELD.h - 8;
    r.x = Math.max(8, Math.min(FIELD.w - 8, nx));
    r.y = Math.max(8, Math.min(FIELD.h - 8, ny));
    if (ds !== 0 || sl !== sr || side !== 0) {
      const last = r.trail[r.trail.length - 1];
      if (!last || Math.hypot(last[0] - r.x, last[1] - r.y) > 1.5) {
        r.trail.push([r.x, r.y]);
        if (r.trail.length > 1500) r.trail.shift();
      }
      this.onchange?.();
    }
    this.battery = Math.max(6000, this.battery - dt * 0.2);
  }

  /** A car's front wheels: −1 full left … 1 full right (the app uses 90 % of the way to the stops). */
  steerFraction() {
    const m = this.motors[this.drive.steer];
    if (!m) return 0;
    return Math.max(-1, Math.min(1, m.angle / (STEER_STOP * 0.9))) * (this.drive.dirSteer || 1);
  }

  /** Moving to (x, y) gets nearer to another robot it touches (moving away is always allowed). */
  _closer(x, y) {
    const { x: ox, y: oy } = this.robot;
    for (const b of FIELD_ROBOTS.values()) {
      if (b === this || !b.running) continue;
      const d = Math.hypot(b.robot.x - x, b.robot.y - y);
      if (d < ROBOT_R * 2 && d < Math.hypot(b.robot.x - ox, b.robot.y - oy)) return true;
    }
    return false;
  }

  reset() {
    const s = this.number === 1 ? activeField()?.start : null; // the user's field says where robot 1 starts
    Object.assign(this.robot, s ? { x: s.x, y: s.y, heading: (s.h * Math.PI) / 180 } : { ...(START[this.number] ?? START[1]), heading: 0 }, { trail: [] });
    this.onchange?.();
  }

  /** Distance from robot front to the nearest wall along the heading, cm. */
  wallDistance() {
    const { x, y, heading: h } = this.robot;
    const c = Math.cos(h);
    const s = Math.sin(h);
    const ts = [];
    if (c > 1e-6) ts.push((FIELD.w - x) / c);
    if (c < -1e-6) ts.push(-x / c);
    if (s > 1e-6) ts.push((FIELD.h - y) / s);
    if (s < -1e-6) ts.push(-y / s);
    // obstacles: the nearest hit of the ray with a rectangle (slab method)
    for (const o of allObstacles()) {
      let t0 = 0;
      let t1 = Infinity;
      for (const [p, dir, lo, hi] of [[x, c, o.x, o.x + o.w], [y, s, o.y, o.y + o.h]]) {
        if (Math.abs(dir) < 1e-9) {
          if (p < lo || p > hi) t0 = Infinity;
          continue;
        }
        const a = (lo - p) / dir;
        const b = (hi - p) / dir;
        t0 = Math.max(t0, Math.min(a, b));
        t1 = Math.min(t1, Math.max(a, b));
      }
      if (t0 <= t1 && t0 > 0) ts.push(t0);
    }
    // other robots: the nearest hit of the ray with their circle
    for (const b of FIELD_ROBOTS.values()) {
      if (b === this || !b.running) continue;
      const dx = b.robot.x - x;
      const dy = b.robot.y - y;
      const along = dx * c + dy * s;
      const miss = dx * dx + dy * dy - along * along;
      if (along > 0 && miss < ROBOT_R * ROBOT_R) ts.push(along - Math.sqrt(ROBOT_R * ROBOT_R - miss));
    }
    const d = Math.min(...ts) - 6;
    return d > 250 ? 255 : Math.max(3, Math.round(d));
  }

  /**
   * What an EV3 IR sensor on the robot's nose sees of the beacon: { heading −25..25, distance 0..100 }
   * or null (behind, too far). Scales are approximations: ±25 ≈ ±50°, 100 ≈ 2 m.
   */
  beaconSeen() {
    const b = WORLD.beacon;
    if (!b.on) return null;
    const { x, y, heading } = this.robot;
    let a = Math.atan2(b.y - y, b.x - x) - heading;
    a = Math.atan2(Math.sin(a), Math.cos(a)); // −π..π, positive = to the right (y points down)
    const deg = (a * 180) / Math.PI;
    const cm = Math.hypot(b.x - x, b.y - y);
    if (Math.abs(deg) > 75 || cm > 200) return null;
    return { heading: Math.max(-25, Math.min(25, Math.round(deg / 2))), distance: Math.min(100, Math.round(cm / 2)) };
  }

  // the light / color sensor sits 6 cm in front
  _sensorAt() {
    const { x, y, heading: h } = this.robot;
    return [x + 6 * Math.cos(h), y + 6 * Math.sin(h)];
  }
  /** A black line under the sensor (the standard oval, or the user's lines). */
  onLine() {
    return colorAt(activeField(), ...this._sensorAt()) === 1;
  }
  /** The floor's color under the sensor, NXT numbers: 1 black … 6 white (lib/fieldMap.js). */
  colorUnder() {
    return colorAt(activeField(), ...this._sensorAt());
  }
  /** Reflected light under the sensor, 0–100. */
  reflected() {
    return REFLECT[this.colorUnder()] ?? 70;
  }

  readInput(port) {
    const inp = this.inputs[port];
    const T = inp.type;
    let raw = 1023;
    let scaled = 0;
    if (T === 1) {
      const pressed = this.bumped ? 1 : 0;
      raw = pressed ? 180 : 1023;
      if ((inp.mode & 0xe0) === 0x40) {
        if (pressed !== inp.last) inp.count++;
        scaled = inp.count;
      } else scaled = pressed;
      inp.last = pressed;
    } else if (T === 5 || T === 6 || (T >= 0x0e && T <= 0x11)) {
      scaled = Math.round(28 + ((this.reflected() - 8) * 34) / 62); // 28 black … 62 white
      raw = Math.round(1023 - scaled * 10);
    } else if (T === 7 || T === 8) {
      scaled = Math.round(this.soundLevel + Math.random() * 3);
      raw = scaled * 10;
    } else if (T === 0x0d) {
      scaled = this.colorUnder(); // NXT color numbers
    } else if (T === 2) {
      scaled = 215;
    }
    return { raw, normalized: raw, scaled };
  }

  // ---------- the screen ----------
  /** What the screen shows now, as the NXT keeps it (lib/lcd.js toPages). */
  screenPages() {
    if (this.written) return this.written.slice();
    if (this.program) return this.plcd.toPages();
    const lcd = new Lcd();
    lcd.text(2, 0, this.name.slice(0, 11));
    const level = Math.max(0, Math.min(4, Math.round((this.battery - 6500) / 450)));
    lcd.rect(84, 1, 13, 5);
    for (let i = 0; i < level; i++) lcd.line(86 + i * 3, 3, 87 + i * 3, 3);
    lcd.line(0, 9, 99, 9);
    const files = [...this.files.keys()];
    const label = this.menu.file != null ? files[this.menu.file % files.length] ?? '' : SIM_MENU[this.menu.item];
    lcd.text(Math.max(0, Math.round((100 - label.length * 6) / 2)), 34, label);
    lcd.text(4, 34, '<');
    lcd.text(91, 34, '>');
    // an icon above the name: a folder for the menu, a page for a file
    lcd.rect(this.menu.file == null ? 38 : 42, 13, this.menu.file == null ? 24 : 16, 16);
    if (this.menu.file != null) lcd.line(52, 13, 58, 19);
    return lcd.toPages();
  }

  /** A button of the brick pressed (BUTTON codes of lib/nxt.js). */
  press(code) {
    this.written = null;
    const n = this.menu.file != null ? this.files.size || 1 : SIM_MENU.length;
    const step = code === BUTTON.left ? -1 : code === BUTTON.right ? 1 : 0;
    if (step && this.menu.file != null) this.menu.file = (this.menu.file + step + n) % n;
    else if (step) this.menu.item = (this.menu.item + step + n) % n;
    else if (code === BUTTON.enter && this.menu.file == null && this.menu.item === 0) this.menu.file = 0;
    else if (code === BUTTON.exit) {
      if (this.program) this.endProgram();
      this.menu.file = null;
    }
    this.onchange?.();
  }

  // ---------- programs on the brick ----------
  /** Start a file: an .rxe made by the block compiler runs in the VM against this simulated brick. */
  runProgram(name) {
    this.endProgram();
    this.program = name;
    this.screen = [];
    this.plcd.clear();
    this.programError = null;
    let vm;
    try {
      vm = new RxeVm(this.files.get(name), this._vmIo());
    } catch {
      return; // not a program this VM understands (the demo files): it just "runs" until stopped
    }
    this._vmStart = performance.now();
    this._vmTimer = setInterval(() => {
      try {
        if (!vm.run(3000)) this.endProgram();
      } catch (e) {
        this.programError = e.message;
        this.endProgram();
      }
    }, 5);
  }

  /** The program ends: the brick resets its motors, like the firmware does. */
  endProgram() {
    if (this._vmTimer) {
      clearInterval(this._vmTimer);
      this._vmTimer = null;
      for (const mo of this.motors) Object.assign(mo, { power: 0, mode: 0, run: 0, limit: 0 });
    }
    this.program = null;
  }

  _vmIo() {
    const pend = this.motors.map(() => ({}));
    const NAMES = { [OUT.SPEED]: 'power', [OUT.MODE]: 'mode', [OUT.REG_MODE]: 'reg', [OUT.TURN_RATIO]: 'turn', [OUT.RUN_STATE]: 'run', [OUT.TACH_LIMIT]: 'limit' };
    return {
      tick: () => Math.round(performance.now() - this._vmStart),
      setOut: (port, prop, v) => {
        const mo = this.motors[port];
        if (!mo) return;
        if (prop !== OUT.FLAGS) {
          if (NAMES[prop]) pend[port][NAMES[prop]] = v;
          return;
        }
        if (v & 0x08) mo.tacho = 0;
        if (v & 0x20) mo.block = 0;
        if (v & 0x40) mo.rot = 0;
        if (v & 0x07) {
          Object.assign(mo, pend[port]);
          if (v & 0x04) mo.tacho = 0;
          mo.run = mo.run === 0x20 && mo.power !== 0 ? 0x20 : 0;
        }
        pend[port] = {};
      },
      getOut: (port, prop) => {
        const mo = this.motors[port];
        if (!mo) return 0;
        const v = { [OUT.RUN_STATE]: mo.run, [OUT.SPEED]: mo.power, [OUT.ACTUAL_SPEED]: mo.run ? mo.power : 0, [OUT.TACH_COUNT]: mo.tacho,
          [OUT.TACH_LIMIT]: mo.limit, [OUT.BLOCK_TACH_COUNT]: mo.block, [OUT.ROTATION_COUNT]: mo.rot, [OUT.MODE]: mo.mode }[prop];
        return Math.round(v ?? 0);
      },
      setIn: (port, prop, v) => {
        const inp = this.inputs[port];
        if (!inp) return;
        if (prop === IN.TYPE) Object.assign(inp, { type: v, count: 0 });
        else if (prop === IN.MODE) Object.assign(inp, { mode: v, count: 0 });
      },
      getIn: (port, prop) => {
        if (!this.inputs[port] || prop === IN.INVALID) return 0;
        const v = this.readInput(port);
        if (prop === IN.TYPE) return this.inputs[port].type;
        if (prop === IN.MODE) return this.inputs[port].mode;
        return prop === IN.SCALED ? v.scaled : prop === IN.NORMRAW ? v.normalized : v.raw;
      },
      syscall: (id, a) => {
        if (id === SYS.SOUND_PLAY_TONE) {
          this.tones.push({ hz: a.get(1), ms: a.get(2), t: performance.now() });
          if (this.tones.length > 50) this.tones.shift();
          this.onchange?.();
        } else if (id === SYS.DRAW_TEXT) {
          if (a.get(3) & 1) {
            this.screen = [];
            this.plcd.clear();
          }
          this.screen.push({ y: a.get(1)[1], text: a.text(2) });
          // the NXT counts y from the bottom: the text's baseline row; 56 is the top line
          this.plcd.text(a.get(1)[0], 63 - a.get(1)[1] - 7, a.text(2));
          this.onchange?.();
        } else if (id === SYS.DRAW_POINT || id === SYS.DRAW_LINE || id === SYS.DRAW_CIRCLE) {
          const opts = a.get(id === SYS.DRAW_POINT ? 2 : 3);
          if (opts & 1) this.plcd.clear();
          const [x, y] = a.get(1);
          if (id === SYS.DRAW_POINT) this.plcd.dot(x, 63 - y);
          else if (id === SYS.DRAW_LINE) {
            const [x2, y2] = a.get(2);
            this.plcd.line(x, 63 - y, x2, 63 - y2);
          } else this.plcd.circle(x, 63 - y, a.get(2));
          this.onchange?.();
        } else if (id === SYS.LS_WRITE) {
          const port = a.get(1);
          const lowspeed = this.inputs[port]?.type === 0x0a || this.inputs[port]?.type === 0x0b;
          if (!lowspeed || port !== this.i2cPort) return a.set(0, -32);
          const reg = a.bytes(2)[1];
          this.lsBuf[port] = reg === 0x42 ? [this.wallDistance()].slice(0, a.get(3)) : new Array(a.get(3)).fill(0);
          a.set(0, 0);
        } else if (id === SYS.LS_CHECK_STATUS) {
          a.set(2, this.lsBuf[a.get(1)]?.length ?? 0);
          a.set(0, 0);
        } else if (id === SYS.LS_READ) {
          const port = a.get(1);
          a.setBytes(2, (this.lsBuf[port] ?? []).slice(0, a.get(3)));
          this.lsBuf[port] = [];
          a.set(0, 0);
        } else if (id === SYS.RANDOM) a.set(0, Math.floor(Math.random() * 65536) - 32768);
        else if (id === SYS.SOUND_GET_STATE) {
          a.set(0, 0);
          a.set(1, 0);
        }
      },
    };
  }

  // ---------- LCP ----------
  /** Handle one telegram; returns reply bytes or null. */
  handle(m) {
    const type = m[0];
    const cmd = m[1];
    const wantsReply = (type & 0x80) === 0;
    let status = 0;
    let body = [];
    const dv = new DataView(m.buffer, m.byteOffset, m.byteLength);

    switch (cmd) {
      case CMD.SET_OUTPUT_STATE: {
        const ports = m[2] === 0xff ? [0, 1, 2] : [m[2]];
        for (const p of ports) {
          const mo = this.motors[p];
          mo.power = dv.getInt8(3);
          mo.mode = m[4];
          mo.reg = m[5];
          mo.turn = dv.getInt8(6);
          mo.run = m[7] === 0x20 && mo.power !== 0 ? 0x20 : 0;
          mo.limit = dv.getUint32(8, true);
          mo.tacho = 0;
        }
        break;
      }
      case CMD.GET_OUTPUT_STATE: {
        const mo = this.motors[m[2]];
        const b = new Uint8Array(22);
        const bd = new DataView(b.buffer);
        b[0] = m[2];
        bd.setInt8(1, mo.power);
        b[2] = mo.mode;
        b[3] = mo.reg;
        bd.setInt8(4, mo.turn);
        b[5] = mo.run;
        bd.setUint32(6, mo.limit, true);
        bd.setInt32(10, Math.round(mo.tacho), true);
        bd.setInt32(14, Math.round(mo.block), true);
        bd.setInt32(18, Math.round(mo.rot), true);
        body = [...b];
        break;
      }
      case CMD.RESET_MOTOR_POSITION: {
        const mo = this.motors[m[2]];
        if (m[3]) mo.block = 0;
        else mo.rot = 0;
        break;
      }
      case CMD.SET_INPUT_MODE:
        this.inputs[m[2]].type = m[3];
        this.inputs[m[2]].mode = m[4];
        this.inputs[m[2]].count = 0;
        break;
      case CMD.GET_INPUT_VALUES: {
        const inp = this.inputs[m[2]];
        const v = this.readInput(m[2]);
        const b = new Uint8Array(13);
        const bd = new DataView(b.buffer);
        b[0] = m[2];
        b[1] = 1; // valid
        b[2] = 0;
        b[3] = inp.type;
        b[4] = inp.mode;
        bd.setUint16(5, v.raw, true);
        bd.setUint16(7, v.normalized, true);
        bd.setInt16(9, v.scaled, true);
        bd.setInt16(11, v.scaled, true);
        body = [...b];
        break;
      }
      case CMD.LS_WRITE: {
        const port = m[2];
        const tx = [...m.slice(5, 5 + m[3])];
        const rxLen = m[4];
        if (this.inputs[port].type !== 0x0b && this.inputs[port].type !== 0x0a) {
          status = 0xdd;
          break;
        }
        if (port !== this.i2cPort) {
          status = 0xe0; // nothing answers on this port's I2C bus
          break;
        }
        // 0x42: distance; 0x08: vendor id, 0x10: device type (how sensors identify themselves)
        const ascii = (s) => [...s.padEnd(8, '\0')].map((ch) => ch.charCodeAt(0));
        const reg = tx[1];
        const data = reg === 0x42 ? [this.wallDistance()] : reg === 0x08 ? ascii('LEGO') : reg === 0x10 ? ascii('Sonar') : [];
        this.lsBuf[port] = rxLen ? [...data, ...new Array(rxLen).fill(0)].slice(0, rxLen) : [];
        break;
      }
      case CMD.LS_GET_STATUS:
        body = [this.lsBuf[m[2]].length];
        break;
      case CMD.LS_READ: {
        const d = this.lsBuf[m[2]];
        const b = new Uint8Array(17);
        b[0] = d.length;
        b.set(d.slice(0, 16), 1);
        this.lsBuf[m[2]] = [];
        body = [...b];
        break;
      }
      case CMD.PLAY_TONE:
        this.tones.push({ hz: dv.getUint16(2, true), ms: dv.getUint16(4, true), t: performance.now() });
        if (this.tones.length > 50) this.tones.shift();
        this.onchange?.();
        break;
      case CMD.PLAY_SOUND_FILE:
      case CMD.STOP_SOUND_PLAYBACK:
      case CMD.KEEP_ALIVE:
        if (cmd === CMD.KEEP_ALIVE) body = [0x60, 0xea, 0, 0];
        break;
      case CMD.GET_BATTERY_LEVEL: {
        const v = Math.round(this.battery);
        body = [v & 0xff, v >> 8];
        break;
      }
      case CMD.START_PROGRAM: {
        const name = dec(m, 2, 20);
        if (!this.files.has(name)) status = 0x87;
        else this.runProgram(name);
        break;
      }
      case CMD.STOP_PROGRAM:
        if (!this.program) status = 0xec;
        this.endProgram();
        break;
      case CMD.GET_CURRENT_PROGRAM_NAME:
        if (!this.program) status = 0xec;
        body = [...enc(this.program ?? '', 20)];
        break;
      case CMD.MESSAGE_WRITE:
        this.inbox[m[2]].push(m.slice(4, 4 + m[3]));
        // echo program: anything sent to box N appears in response box N+10
        this.inbox[m[2] + 10].push(m.slice(4, 4 + m[3]));
        break;
      case CMD.MESSAGE_READ: {
        const q = this.inbox[m[2]];
        if (!q.length) {
          status = 0x40;
          body = new Array(61).fill(0);
          break;
        }
        const msg = m[4] ? q.shift() : q[0];
        const b = new Uint8Array(61);
        b[0] = m[3];
        b[1] = msg.length;
        b.set(msg.slice(0, 59), 2);
        body = [...b];
        break;
      }
      case CMD.GET_FIRMWARE_VERSION:
        body = [0x7c, 0x01, 0x1c, 0x01]; // protocol 1.124, firmware 1.28
        break;
      case CMD.GET_DEVICE_INFO: {
        const b = new Uint8Array(30);
        b.set(enc(this.name, 15), 0);
        b.set([0x00, 0x16, 0x53, 0x0a, 0x0b, 0x0c, 0x00], 15);
        const used = [...this.files.values()].reduce((a, f) => a + f.length, 0);
        new DataView(b.buffer).setUint32(26, 110000 - used, true);
        body = [...b];
        break;
      }
      case CMD.SET_BRICK_NAME:
        this.name = dec(m, 2, 16);
        break;
      case CMD.FIND_FIRST:
      case CMD.FIND_NEXT: {
        let h;
        if (cmd === CMD.FIND_FIRST) {
          const pat = dec(m, 2, 20);
          const ext = pat.startsWith('*.') && pat !== '*.*' ? pat.slice(1) : null;
          const list = [...this.files.keys()].filter((n) => !ext || n.endsWith(ext));
          h = this.nextHandle++;
          this.handles.set(h, { kind: 'find', list, i: 0 });
        } else h = m[2];
        const f = this.handles.get(h);
        if (!f || f.i >= f.list.length) {
          status = 0x87;
          this.handles.delete(h);
          body = [h, ...new Array(24).fill(0)];
          break;
        }
        const name = f.list[f.i++];
        const b = new Uint8Array(25);
        b[0] = h;
        b.set(enc(name, 20), 1);
        new DataView(b.buffer).setUint32(21, this.files.get(name).length, true);
        body = [...b];
        break;
      }
      case CMD.OPEN_READ: {
        const name = dec(m, 2, 20);
        if (!this.files.has(name)) {
          status = 0x87;
          body = [0, 0, 0, 0, 0];
          break;
        }
        const h = this.nextHandle++;
        this.handles.set(h, { kind: 'read', name, pos: 0 });
        const size = this.files.get(name).length;
        body = [h, size & 0xff, (size >> 8) & 0xff, (size >> 16) & 0xff, size >>> 24];
        break;
      }
      case CMD.READ: {
        const f = this.handles.get(m[2]);
        const want = m[3] | (m[4] << 8);
        const data = this.files.get(f.name).slice(f.pos, f.pos + want);
        f.pos += data.length;
        body = [m[2], data.length & 0xff, data.length >> 8, ...data];
        break;
      }
      case CMD.OPEN_WRITE: {
        const name = dec(m, 2, 20);
        if (this.files.has(name)) {
          status = 0x8f; // file exists
          body = [0];
          break;
        }
        const size = dv.getUint32(22, true);
        const h = this.nextHandle++;
        this.handles.set(h, { kind: 'write', name, data: new Uint8Array(size), pos: 0 });
        body = [h];
        break;
      }
      case CMD.WRITE: {
        const f = this.handles.get(m[2]);
        const data = m.slice(3);
        f.data.set(data, f.pos);
        f.pos += data.length;
        body = [m[2], data.length & 0xff, data.length >> 8];
        break;
      }
      case CMD.CLOSE: {
        const f = this.handles.get(m[2]);
        if (f?.kind === 'write') this.files.set(f.name, f.data);
        if (!f) status = 0x88;
        this.handles.delete(m[2]);
        body = [m[2]];
        break;
      }
      case CMD.DELETE: {
        const name = dec(m, 2, 20);
        if (!this.files.delete(name)) status = 0x87;
        body = [...enc(name, 20)];
        break;
      }
      case CMD.READ_IO_MAP: {
        const mod = dv.getUint32(2, true);
        const off = dv.getUint16(6, true);
        const n = Math.min(dv.getUint16(8, true), 55);
        const data = new Uint8Array(n);
        if (mod === MODULE.DISPLAY && off >= 119) data.set(this.screenPages().slice(off - 119, off - 119 + n));
        body = [...m.slice(2, 6), n & 0xff, n >> 8, ...data];
        break;
      }
      case CMD.WRITE_IO_MAP: {
        const mod = dv.getUint32(2, true);
        const off = dv.getUint16(6, true);
        const n = dv.getUint16(8, true);
        if (mod === MODULE.DISPLAY && off >= 119 && off - 119 + n <= 800) {
          this.written ??= this.screenPages();
          this.written.set(m.slice(10, 10 + n), off - 119);
        } else if (mod === MODULE.UI && off === 28 && n === 1) this.press(m[10]);
        body = [...m.slice(2, 6), n & 0xff, n >> 8];
        break;
      }
      default:
        status = 0xbe;
    }
    if (!wantsReply) return null;
    return Uint8Array.from([REPLY, cmd, status, ...body]);
  }
}

/** Transport wrapper around SimBrick, same interface as SerialTransport. */
export class SimTransport {
  constructor({ robot = 1 } = {}) {
    this.robot = robot; // which robot on the field (stores/fleet.js)
    this.onmessage = null;
    this.ondisconnect = null;
  }

  static isSupported() {
    return true;
  }

  get label() {
    return t('connect.sim');
  }

  async open() {
    this.brick = fieldBrick(this.robot);
    this.brick.start();
  }

  async send(telegram) {
    const copy = Uint8Array.from(telegram);
    const reply = this.brick.handle(copy);
    if (!reply) return;
    // a real brick answers in order, with a few ms of latency
    const at = Math.max(performance.now(), this._lastReplyAt ?? 0) + 2 + Math.random() * 6;
    this._lastReplyAt = at;
    setTimeout(() => this.onmessage?.(reply), at - performance.now());
  }

  async close() {
    this.brick?.stop();
  }
}
