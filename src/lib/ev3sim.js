// Simulated EV3 (Robot Educator of the 45544 set) for the simulator transport.
// Decodes the same bytecodes the driver sends, so tests also check the encoding;
// the robot drives on the shared simulator field (lib/simulator.js).
//   motors: A medium, B/C large wheels, D empty
//   sensors: what the Sensors tab has (the set the user picked), or 1 touch, 2 gyro, 3 color, 4 ultrasonic

import { t } from '../i18n/index.js';
import { fieldBrick, WORLD } from './simulator.js';
import { IR_SEEK, IR_REMOTE, IR_CHANNELS, irCodeOf } from './irbeacon.js';
import { OP, SUB, SYS, TYPE, DEVICE, PROJECTS } from './ev3.js';
import { RbfVm } from './rbf.js';
import { Lcd } from './lcd.js';

const enc = new TextEncoder();
const dec = new TextDecoder();

// our sensor ids → the device the simulated brick reports
const DEVICE_FOR = {
  touch: DEVICE.TOUCH,
  gyro: DEVICE.GYRO,
  gyroRate: DEVICE.GYRO,
  colorFull: DEVICE.COLOR,
  lightActive: DEVICE.COLOR,
  lightAmbient: DEVICE.COLOR,
  ultrasonic: DEVICE.ULTRASONIC,
  infrared: DEVICE.INFRARED,
  irBeacon: DEVICE.INFRARED,
  irRemote: DEVICE.INFRARED,
};
const DEFAULT_SENSORS = [DEVICE.TOUCH, DEVICE.GYRO, DEVICE.COLOR, DEVICE.ULTRASONIC];

export class Ev3Sim {
  /** sensors: sensor ids per port (the Sensors tab); none chosen → the Robot Educator's sensors. */
  constructor({ sensors, robot = 1 } = {}) {
    // the robot's body on the shared field, with four motors
    this.world = fieldBrick(robot, 4);
    this.name = 'EV3 (sim)';
    const chosen = (sensors ?? []).slice(0, 4).map((id) => DEVICE_FOR[id] ?? DEVICE.NONE);
    this.sensorTypes = chosen.some((d) => d !== DEVICE.NONE) ? [...chosen, DEVICE.NONE, DEVICE.NONE, DEVICE.NONE, DEVICE.NONE].slice(0, 4) : DEFAULT_SENSORS;
    WORLD.beacon.on = this.sensorTypes.includes(DEVICE.INFRARED);
    this.motorTypes = [DEVICE.MEDIUM_MOTOR, DEVICE.LARGE_MOTOR, DEVICE.LARGE_MOTOR, DEVICE.NONE];
    this.files = new Map([
      [PROJECTS + 'Demo/Demo.rbf', new Uint8Array(800)],
      [PROJECTS + 'Demo/Hello.rsf', new Uint8Array(2400)],
    ]);
    this.handles = new Map();
    this.nextHandle = 1;
    this.running = null;
    this.tones = this.world.tones;
  }

  /** Handle one telegram, return the reply (or null). */
  handle(f) {
    const type = f[2];
    if (type === TYPE.DIRECT || type === TYPE.DIRECT_NOREPLY) {
      const globals = f[3] | ((f[4] & 0x03) << 8);
      const g = new DataView(new ArrayBuffer(globals));
      let ok = true;
      try {
        this._run(f, 5, g);
      } catch {
        ok = false;
      }
      if (type === TYPE.DIRECT_NOREPLY) return null;
      return Uint8Array.from([f[0], f[1], ok ? TYPE.DIRECT_OK : TYPE.DIRECT_ERR, ...new Uint8Array(g.buffer)]);
    }
    if (type === TYPE.SYSTEM) {
      const [status, data] = this._system(f[3], f.subarray(4));
      return Uint8Array.from([f[0], f[1], status === 0 || status === 8 ? TYPE.SYSTEM_OK : TYPE.SYSTEM_ERR, f[3], status, ...data]);
    }
    return null;
  }

  // ---- bytecode interpreter (only what the driver uses) ----

  _run(f, i, g) {
    const param = () => {
      const b = f[i++];
      if (!(b & 0x80)) {
        if (!(b & 0x40)) return b & 0x20 ? (b & 0x3f) - 64 : b & 0x3f; // LC0
        return { global: !!(b & 0x20), index: b & 0x1f }; // GV0 / LV0
      }
      if (b === 0x84) {
        const end = f.indexOf(0, i);
        const s = dec.decode(f.subarray(i, end));
        i = end + 1;
        return s;
      }
      if (b & 0x40) return { global: !!(b & 0x20), index: f[i++] }; // GV1 (one index byte)
      const size = b & 0x07;
      const dv = new DataView(f.buffer, f.byteOffset + i);
      i += size === 1 ? 1 : size === 2 ? 2 : 4;
      return size === 1 ? dv.getInt8(0) : size === 2 ? dv.getInt16(0, true) : dv.getInt32(0, true);
    };
    const out = (ref) => ref.index;
    const ports = (nos) => [0, 1, 2, 3].filter((p) => nos & (1 << p));
    const motor = (p) => this.world.motors[p];
    while (i < f.length) {
      const op = f[i++];
      switch (op) {
        case OP.OUTPUT_POWER: {
          param();
          const nos = param();
          const power = param();
          for (const p of ports(nos)) Object.assign(motor(p), { power, limit: 0 });
          break;
        }
        case OP.OUTPUT_START: {
          param();
          for (const p of ports(param())) Object.assign(motor(p), { run: 0x20, mode: 1, tacho: 0 });
          break;
        }
        case OP.OUTPUT_STOP: {
          param();
          const nos = param();
          param();
          for (const p of ports(nos)) Object.assign(motor(p), { power: 0, run: 0, mode: 0, limit: 0 });
          break;
        }
        case OP.OUTPUT_STEP_POWER: {
          param();
          const nos = param();
          const power = param();
          const s1 = param();
          const s2 = param();
          const s3 = param();
          param();
          for (const p of ports(nos)) Object.assign(motor(p), { power, run: 0x20, mode: 1, tacho: 0, limit: s1 + s2 + s3 });
          break;
        }
        case OP.OUTPUT_CLR_COUNT: {
          param();
          for (const p of ports(param())) motor(p).rot = 0;
          break;
        }
        case OP.OUTPUT_GET_COUNT: {
          param();
          const p = param();
          g.setInt32(out(param()), Math.round(motor(p).rot), true);
          break;
        }
        case OP.OUTPUT_TEST: {
          param();
          const busy = ports(param()).some((p) => motor(p).run && motor(p).power);
          g.setUint8(out(param()), busy ? 1 : 0);
          break;
        }
        case OP.SOUND: {
          const cmd = param();
          if (cmd === SUB.TONE) {
            param();
            const hz = param();
            const ms = param();
            this.tones.push({ hz, ms, t: performance.now() });
            if (this.tones.length > 50) this.tones.shift();
          } else if (cmd === SUB.PLAY || cmd === SUB.REPEAT) {
            param();
            this.played = param(); // the file's path, for tests
          }
          break;
        }
        case OP.UI_BUTTON: {
          const cmd = param();
          const b = param();
          if (cmd === SUB.BUTTON_PRESS) this.menuItem = (this.menuItem ?? 0) + (b === 4 ? 1 : b === 5 ? -1 : 0);
          this.world.onchange?.();
          break;
        }
        case OP.UI_DRAW: {
          const cmd = param();
          const lcd = (this.world.lcd ??= new Lcd(178, 128));
          if (cmd === SUB.DRAW_FILLWINDOW) {
            param(); param(); param();
            lcd.clear();
          } else if (cmd === SUB.DRAW_LINE) {
            param();
            lcd.line(param(), param(), param(), param());
          } else if (cmd === SUB.DRAW_CIRCLE) {
            param();
            lcd.circle(param(), param(), param());
          } else if (cmd === SUB.DRAW_PIXEL) {
            param();
            lcd.dot(param(), param());
          } else if (cmd !== SUB.DRAW_UPDATE) throw new Error('ui');
          this.world.onchange?.();
          break;
        }
        case OP.UI_READ: {
          const cmd = param();
          if (cmd === SUB.GET_VBATT) g.setFloat32(out(param()), 7.9, true);
          else if (cmd === SUB.GET_FW_VERS) this._str(g, param(), param(), 'V1.10E');
          else throw new Error('ui');
          break;
        }
        case OP.COM_GET: {
          const cmd = param();
          if (cmd === SUB.GET_BRICKNAME) this._str(g, param(), param(), this.name);
          else if (cmd === SUB.GET_ID) {
            param();
            this._str(g, param(), param(), '001653aabbcc');
          } else throw new Error('com');
          break;
        }
        case OP.COM_SET: {
          if (param() !== SUB.SET_BRICKNAME) throw new Error('com');
          this.name = param();
          break;
        }
        case OP.INPUT_DEVICE: {
          const cmd = param();
          param(); // layer
          const port = param();
          if (cmd === SUB.GET_TYPEMODE) {
            const type = port >= 16 ? this.motorTypes[port - 16] : this.sensorTypes[port];
            g.setUint8(out(param()), type ?? DEVICE.NONE);
            g.setUint8(out(param()), 0);
          } else if (cmd === SUB.READY_SI) {
            param(); // type
            const mode = param();
            const n = param();
            const v = this._siValues(port, mode);
            for (let k = 0; k < n; k++) g.setFloat32(out(param()), v[k] ?? 0, true);
          } else throw new Error('input');
          break;
        }
        case OP.FILE: {
          if (param() !== SUB.LOAD_IMAGE) throw new Error('file');
          param();
          const name = param();
          if (!this.files.has(name)) throw new Error('no file');
          g.setInt32(out(param()), this.files.get(name).length, true);
          g.setInt32(out(param()), 0, true);
          this._loaded = name;
          break;
        }
        case OP.PROGRAM_START:
          param();
          param();
          param();
          param();
          this.runProgram(this._loaded);
          break;
        case OP.PROGRAM_STOP:
          param();
          this.endProgram();
          break;
        default:
          throw new Error('op ' + op.toString(16));
      }
    }
  }

  /** A program the compiler wrote runs on the simulated brick; other files just "run". */
  runProgram(path) {
    this.endProgram();
    this.running = path;
    this.programError = null;
    let vm;
    try {
      vm = new RbfVm(this.files.get(path), this._vmIo());
    } catch {
      return; // not a program this VM understands (the demo file)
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

  endProgram() {
    if (this._vmTimer) {
      clearInterval(this._vmTimer);
      this._vmTimer = null;
      for (const m of this.world.motors) Object.assign(m, { power: 0, run: 0, mode: 0, limit: 0 });
    }
    this.running = null;
  }

  _vmIo() {
    const motor = (p) => this.world.motors[p];
    const speed = new Map();
    return {
      tick: () => Math.round(performance.now() - this._vmStart),
      outputSpeed: (p, v) => speed.set(p, v),
      outputPower: (p, v) => speed.set(p, v),
      outputStart: (p) => Object.assign(motor(p), { power: speed.get(p) ?? 0, run: 0x20, mode: 1, limit: 0, tacho: 0 }),
      outputStop: (p) => Object.assign(motor(p), { power: 0, run: 0, mode: 0, limit: 0 }),
      outputStep: (p, v, steps) => Object.assign(motor(p), { power: v, run: 0x20, mode: 1, tacho: 0, limit: steps }),
      outputBusy: (p) => !!(motor(p).run && motor(p).power),
      getCount: (p) => motor(p).rot,
      clrCount: (p) => (motor(p).rot = 0),
      readSi: (port, mode) => this._si(port, mode),
      readSiValues: (port, mode) => this._siValues(port, mode),
      tone: (hz, ms) => {
        this.tones.push({ hz, ms, t: performance.now() });
        if (this.tones.length > 50) this.tones.shift();
        this.world.onchange?.();
      },
      soundBusy: () => false,
      stopSound: () => {},
      drawText: (x, y, text) => {
        (this.world.screen ??= []).push({ y, text });
        this.world.onchange?.();
      },
      fill: () => {
        this.world.screen = [];
        this.world.lcd?.clear();
      },
      pixel: (x, y) => (this.world.lcd ??= new Lcd(178, 128)).dot(x, y),
      line: (x1, y1, x2, y2) => (this.world.lcd ??= new Lcd(178, 128)).line(x1, y1, x2, y2),
      circle: (x, y, r) => (this.world.lcd ??= new Lcd(178, 128)).circle(x, y, r),
      update: () => this.world.onchange?.(),
      battery: () => 7.9,
    };
  }

  /** The screen as lms2012 keeps it in /dev/fb0: 60 bytes a row, 3 dots a byte. */
  _framebuffer() {
    let lcd = this.world.lcd;
    if (!lcd) {
      lcd = new Lcd(178, 128);
      const tabs = ['RUN', 'FILES', 'APPS', 'SET'];
      const i = (((this.menuItem ?? 0) % 4) + 4) % 4;
      lcd.text(4, 2, this.name.slice(0, 16));
      lcd.line(0, 12, 177, 12);
      tabs.forEach((tab, k) => {
        lcd.text(8 + k * 42, 20, tab);
        if (k === i) lcd.rect(5 + k * 42, 17, tab.length * 6 + 5, 13);
      });
      lcd.picture?.('robot');
    }
    const out = new Uint8Array(7680);
    for (let y = 0; y < 128; y++)
      for (let x = 0; x < 178; x++) if (lcd.get(x, y)) out[y * 60 + Math.floor(x / 3)] |= [0xe0, 0x1c, 0x03][x % 3];
    return out;
  }

  _str(g, len, ref, s) {
    const b = enc.encode(s).subarray(0, len - 1);
    for (let k = 0; k < len; k++) g.setUint8(ref.index + k, b[k] ?? 0);
  }

  /** All values of a mode (the IR sensor's seek and remote modes give several). */
  _siValues(port, mode) {
    if (this.sensorTypes[port] !== DEVICE.INFRARED || mode === 0) return [this._si(port, mode)];
    const b = WORLD.beacon;
    const ch = b.channel - 1;
    if (mode === IR_SEEK) {
      const seen = this.world.beaconSeen();
      return Array.from({ length: IR_CHANNELS * 2 }, (_, k) => (Math.floor(k / 2) !== ch ? (k % 2 ? -128 : 0) : !seen ? (k % 2 ? -128 : 0) : k % 2 ? seen.distance : seen.heading));
    }
    if (mode === IR_REMOTE) return Array.from({ length: IR_CHANNELS }, (_, k) => (k === ch ? irCodeOf(b.buttons) : 0));
    return [0];
  }

  _si(port, mode) {
    const w = this.world;
    switch (this.sensorTypes[port]) {
      case DEVICE.TOUCH:
        return w.bumped ? 1 : 0;
      case DEVICE.GYRO:
        return mode === 1 ? 0 : Math.round((w.robot.heading * 180) / Math.PI);
      case DEVICE.COLOR:
        if (mode === 2) return w.colorUnder(); // EV3 color numbers 1–6 match the NXT ones
        return mode === 1 ? 20 : w.reflected();
      case DEVICE.ULTRASONIC:
        return Math.min(255, w.wallDistance());
      case DEVICE.INFRARED: // proximity %: about 70 cm = 100
        return Math.min(100, Math.round((w.wallDistance() * 100) / 70));
      default:
        return 0;
    }
  }

  // ---- system commands: a tiny file system ----

  _system(cmd, p) {
    const dv = new DataView(p.buffer, p.byteOffset, p.length);
    const cstr = (from) => dec.decode(p.subarray(from, p.indexOf(0, from)));
    const u32 = (v) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
    const chunked = (bytes, max) => {
      const h = this.nextHandle++;
      this.handles.set(h, { bytes, off: Math.min(max, bytes.length) });
      return [bytes.length <= max ? 8 : 0, [...u32(bytes.length), h, ...bytes.subarray(0, max)]];
    };
    const more = (h, max) => {
      const s = this.handles.get(h);
      if (!s) return [1, [h]];
      const part = s.bytes.subarray(s.off, s.off + max);
      s.off += part.length;
      return [s.off >= s.bytes.length ? 8 : 0, [h, ...part]];
    };
    switch (cmd) {
      case SYS.LIST_FILES: {
        const path = cstr(2);
        const dirs = new Set();
        const lines = [];
        for (const [name, data] of this.files) {
          if (!name.startsWith(path)) continue;
          const rest = name.slice(path.length);
          if (rest.includes('/')) dirs.add(rest.split('/')[0]);
          else lines.push(`${'0'.repeat(32)} ${data.length.toString(16).toUpperCase().padStart(8, '0')} ${rest}`);
        }
        const text = ['./', '../', ...[...dirs].map((d) => d + '/'), ...lines].join('\n') + '\n';
        return chunked(enc.encode(text), dv.getUint16(0, true));
      }
      case SYS.CONTINUE_LIST_FILES:
      case SYS.CONTINUE_UPLOAD:
        return more(p[0], dv.getUint16(1, true));
      case SYS.BEGIN_UPLOAD: {
        if (cstr(2) === '/dev/fb0') return chunked(this._framebuffer(), dv.getUint16(0, true));
        const data = this.files.get(cstr(2));
        return data ? chunked(data, dv.getUint16(0, true)) : [6, []];
      }
      case SYS.CREATE_DIR:
        return [0, []];
      case SYS.BEGIN_DOWNLOAD: {
        const size = dv.getUint32(0, true);
        const h = this.nextHandle++;
        this.handles.set(h, { path: cstr(4), bytes: new Uint8Array(size), off: 0 });
        return [0, [h]];
      }
      case SYS.CONTINUE_DOWNLOAD: {
        const s = this.handles.get(p[0]);
        if (!s) return [1, [p[0]]];
        const part = p.subarray(1);
        s.bytes.set(part, s.off);
        s.off += part.length;
        if (s.off >= s.bytes.length) {
          this.files.set(s.path, s.bytes);
          return [8, [p[0]]];
        }
        return [0, [p[0]]];
      }
      case SYS.DELETE_FILE:
        return this.files.delete(cstr(0)) ? [0, []] : [6, []];
      default:
        return [10, []];
    }
  }
}

/** Simulator transport for the EV3 model. */
export class Ev3SimTransport {
  /** options: { sensors } — see Ev3Sim. */
  constructor(options = {}) {
    this.options = options;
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
    this.sim = new Ev3Sim(this.options);
    this.sim.world.start();
  }

  async send(telegram) {
    const reply = this.sim.handle(Uint8Array.from(telegram));
    if (!reply) return;
    const at = Math.max(performance.now(), this._lastReplyAt ?? 0) + 2 + Math.random() * 6;
    this._lastReplyAt = at;
    setTimeout(() => this.onmessage?.(reply), at - performance.now());
  }

  async close() {
    WORLD.beacon.on = false;
    this.sim?.endProgram();
    for (const m of this.sim?.world.motors ?? []) Object.assign(m, { power: 0, run: 0, mode: 0 });
    this.sim?.world.stop();
  }
}
