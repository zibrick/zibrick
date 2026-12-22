// LEGO Education Science / Computer Science & AI ("Coral", 2025–2026): Single Motor, Double Motor
// (two motors and a 6-axis IMU in one block), each its own Bluetooth LE device with a battery.
//
//   Facts from LEGO's own Python package `legoeducation` 1.2.0 (BUSL-1.1: facts only, no code) and
//   node-coral (MIT, Nathan Kellenicki). Notes: tools/research/coral-protocol.md.
//   GATT service 0xFD02 (the same UUID as SPIKE Prime, another protocol: no COBS, no CRC),
//     write 0000fd02-0001-…, notify 0000fd02-0002-…
//   advertisement: manufacturer data, company 0x0397: [0x02 Coral][kind: 0 Single Motor,
//     1 Double Motor, 2 Color Sensor, 3 Controller][card color][card serial u16]
//   a message = [id u8][fixed fields, little-endian]; a reply = id + 1; several messages may share a write
//     0 info → 1 [rpc minor, major…]   40 [period u16 ms] notifications on (15–1000, 0 off)
//     110 light [color i8, pattern u8, intensity u8]   112 beep [pattern u8, hz u16, repeats u8]   114 stop sound
//     122 run [mask, direction]   124 run for degrees [mask, degrees i32, direction] (reply 125 at the end)
//     138 stop [mask]   140 speed [mask, speed i8 −100..100]   142 end state [mask, i8: 1 brake]
//     mask: 1 left motor, 2 right motor, 3 both (Single Motor: 1); direction 0 clockwise, 1 counterclockwise
//   notification 60 [len u16][records]: 0 battery [%, usb], 1 IMU [face, yawFace, yaw, pitch, roll i16, …],
//     10 motor [mask, state, absolute u16, power i16, speed i8, position i32, gesture i8], …
// Not tried on a real device: the units of yaw/pitch/roll are a guess (degrees).
import { t } from '../i18n/index.js';
import { fieldBrick } from './simulator.js';
import { BleTransport, subscribe, writeFast } from './ble.js';

export const CORAL_SERVICE = '0000fd02-0000-1000-8000-00805f9b34fb';
export const CORAL_WRITE = '0000fd02-0001-1000-8000-00805f9b34fb';
export const CORAL_NOTIFY = '0000fd02-0002-1000-8000-00805f9b34fb';
export const LEGO_COMPANY = 0x0397;
export const CORAL_KIND = { single: 0, double: 1, color: 2, controller: 3 };

export const MSG = {
  INFO: 0, INFO_REPLY: 1, NOTIFY_ON: 40,
  LIGHT: 110, BEEP: 112, STOP_SOUND: 114,
  RUN: 122, RUN_DEGREES: 124, RUN_DEGREES_DONE: 125, STOP: 138, SPEED: 140, END_STATE: 142,
  NOTIFICATION: 60,
};
/** Record sizes in notification 60 (without the type byte), by type. */
const RECORD = { 0: 2, 1: 20, 3: 3, 4: 1, 10: 12, 12: 13, 15: 6, 16: 1 };
/** Colors of the device light, firmware numbers. */
export const CORAL_COLORS = { black: 0, magenta: 1, purple: 2, blue: 3, azure: 4, turquoise: 5, green: 6, yellow: 7, orange: 8, red: 9, white: 10 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
const i8 = (v) => v & 0xff;
const u16 = (v) => [v & 0xff, (v >> 8) & 0xff];
const i32 = (v) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];

export const REQ = {
  info: () => Uint8Array.of(MSG.INFO),
  notify: (ms) => Uint8Array.of(MSG.NOTIFY_ON, ...u16(ms)),
  light: (color, pattern = 0, intensity = 100) => Uint8Array.of(MSG.LIGHT, i8(color), pattern, intensity),
  beep: (hz, pattern = 0, repeats = 0) => Uint8Array.of(MSG.BEEP, pattern, ...u16(clamp(hz, 0, 2700)), repeats),
  stopSound: () => Uint8Array.of(MSG.STOP_SOUND),
  endState: (mask, state = 1) => Uint8Array.of(MSG.END_STATE, mask, i8(state)),
  /** run at power −100..100: speed (by size) + run (the sign picks the direction), one write */
  run: (mask, power) => Uint8Array.of(MSG.SPEED, mask, i8(Math.abs(power)), MSG.RUN, mask, power < 0 ? 1 : 0),
  runDegrees: (mask, power, degrees) =>
    Uint8Array.of(MSG.SPEED, mask, i8(Math.abs(power)), MSG.RUN_DEGREES, mask, ...i32(Math.round(degrees)), power < 0 ? 1 : 0),
  stop: (mask) => Uint8Array.of(MSG.STOP, mask),
};

/** Notification 60 → { battery?, usb?, imu?: { yaw, pitch, roll }, motors: { [mask]: { state, position, speed } } } or null. */
export function parseNotification(b) {
  if (b?.[0] !== MSG.NOTIFICATION || b.length < 3) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const end = Math.min(b.length, 3 + dv.getUint16(1, true));
  const out = { motors: {} };
  for (let i = 3; i < end; ) {
    const type = b[i];
    const size = RECORD[type];
    if (size == null || i + 1 + size > end) break; // a record we don't know: its size neither
    const p = i + 1;
    if (type === 0) Object.assign(out, { battery: b[p], usb: !!b[p + 1] });
    else if (type === 1) out.imu = { yaw: dv.getInt16(p + 2, true), pitch: dv.getInt16(p + 4, true), roll: dv.getInt16(p + 6, true) };
    else if (type === 10) out.motors[b[p]] = { state: b[p + 1], speed: dv.getInt8(p + 6), position: dv.getInt32(p + 7, true) };
    i = p + size;
  }
  return out;
}

// ---------------------------------------------------------------- client

const LIGHTS = [CORAL_COLORS.green, CORAL_COLORS.blue, CORAL_COLORS.red, CORAL_COLORS.yellow, CORAL_COLORS.white, CORAL_COLORS.magenta];

export class Coral {
  /** kind: 'double' (two motors, IMU) | 'single' */
  constructor(transport, { kind = 'double' } = {}) {
    this.t = transport;
    this.kind = kind;
    this.ports = kind === 'double' ? 2 : 1;
    this.power = Array(this.ports).fill(0);
    this.pos = Array(this.ports).fill(0);
    this.zero = Array(this.ports).fill(0);
    this.turning = Array(this.ports).fill(false); // a run for degrees under way (until its reply)
    this.battery = null;
    this.usb = false;
    this.imu = null;
    this.light = 0;
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.traffic = [];
    this._info = null;
    this._n = 0;
  }

  _log(dir, bytes) {
    this.traffic.push({ dir, hex: toHex(bytes), at: Date.now() });
    if (this.traffic.length > 200) this.traffic.splice(0, this.traffic.length - 200);
  }

  async _write(bytes) {
    this._log('tx', bytes);
    await this.t.send(bytes);
  }

  _mask(port) {
    if (port < 0 || port >= this.ports) throw new Error(`no port ${port}`);
    return 1 << port;
  }

  _onNotify(b) {
    if (b[0] === MSG.NOTIFICATION) {
      if (++this._n % 20 === 1) this._log('rx', b); // ~20 a second: log only some
      const s = parseNotification(b);
      if (!s) return;
      if (s.battery != null) Object.assign(this, { battery: s.battery, usb: s.usb });
      if (s.imu) this.imu = s.imu;
      for (const [mask, m] of Object.entries(s.motors)) {
        const p = Math.log2(Number(mask));
        if (Number.isInteger(p) && p < this.ports) this.pos[p] = m.position;
      }
      return;
    }
    this._log('rx', b);
    if (b[0] === MSG.INFO_REPLY) this._info?.(b);
    else if (b[0] === MSG.RUN_DEGREES_DONE) {
      // a run for degrees ended (or was stopped)
      for (let p = 0; p < this.ports; p++) {
        if (b[1] & (1 << p) && this.turning[p]) {
          this.turning[p] = false;
          this.power[p] = 0;
        }
      }
    }
  }

  async connect() {
    this.t.onnotify = (b) => this._onNotify(b);
    this.t.ondisconnect = () => this.ondisconnect?.();
    await this.t.open();
    const info = new Promise((r) => (this._info = r));
    await this._write(REQ.info());
    await Promise.race([info, sleep(2000)]);
    this._info = null;
    await this._write(REQ.notify(50));
    await this._write(REQ.endState(this.ports === 2 ? 3 : 1, 1)); // brake when stopped, as a LEGO hub's stop does
    await this._write(REQ.light(CORAL_COLORS.green));
    await sleep(150); // the first notification: battery and positions
    this.zero = [...this.pos];
  }

  async disconnect() {
    try {
      await this.stopAllMotors();
    } catch {}
    this.t.ondisconnect = null;
    await this.t.close();
  }

  async getDeviceInfo() {
    return { name: this.t.name };
  }

  async getBatteryPct() {
    return this.battery;
  }

  /** The Double Motor's IMU: { yaw, pitch, roll } in degrees (a guess), or null. */
  get tilt() {
    return this.imu;
  }

  /** power −100..100; degrees > 0: stop after that many degrees (the device counts them). */
  async setMotor(port, power, degrees = 0) {
    const mask = this._mask(port);
    power = clamp(power, -100, 100);
    this.power[port] = power;
    this.turning[port] = degrees > 0 && !!power;
    if (!power) return this._write(REQ.stop(mask));
    return this._write(this.turning[port] ? REQ.runDegrees(mask, power, degrees) : REQ.run(mask, power));
  }

  async getOutputState(port) {
    return { power: this.power[port] ?? 0, runState: this.turning[port] ? 0x20 : 0, rotationCount: this.pos[port] - this.zero[port] };
  }

  async resetMotorPosition(port) {
    this.zero[port] = this.pos[port];
  }

  async stopAllMotors() {
    this.power.fill(0);
    this.turning.fill(false);
    const mask = this.ports === 2 ? 3 : 1;
    await this._write(REQ.stop(mask));
    await this._write(REQ.stop(mask)); // once more: a lost "stop" is the one that matters
  }

  /** The device beeps by itself; it has no length setting. */
  async playTone(hz) {
    await this._write(REQ.beep(hz));
  }

  async stopSound() {
    await this._write(REQ.stopSound());
  }

  /** Next color of the light (the Action button). */
  async nextLight() {
    this.light = (this.light + 1) % LIGHTS.length;
    await this._write(REQ.light(LIGHTS[this.light]));
  }
}

// ---------------------------------------------------------------- Web Bluetooth

export class CoralBleTransport extends BleTransport {
  static kind = 'double';
  static defaultName = 'LEGO Double Motor';

  constructor() {
    super();
    this.onnotify = null;
    this.char = null;
  }

  requestOptions() {
    // the kind byte, without its top bit (node-coral masks it too: its meaning is unknown)
    const kind = CORAL_KIND[this.constructor.kind];
    const md = { companyIdentifier: LEGO_COMPANY, dataPrefix: Uint8Array.of(0x02, kind), mask: Uint8Array.of(0xff, 0x7f) };
    return { filters: [{ manufacturerData: [md] }], optionalServices: [CORAL_SERVICE] };
  }

  async setup(server) {
    const svc = await server.getPrimaryService(CORAL_SERVICE);
    this.char = await svc.getCharacteristic(CORAL_WRITE);
    await subscribe(await svc.getCharacteristic(CORAL_NOTIFY), (b) => this.onnotify?.(b));
  }

  async send(bytes) {
    await writeFast(this.char, bytes);
  }
}

export class CoralSingleBleTransport extends CoralBleTransport {
  static kind = 'single';
  static defaultName = 'LEGO Single Motor';
}

// ---------------------------------------------------------------- simulator

/** A simulated Double Motor (or Single Motor) on the shared field: motor i = the field's motor i. */
export class CoralSimTransport {
  static kind = 'double';

  constructor({ robot = 1 } = {}) {
    this.robot = robot;
    this.onnotify = null;
    this.ondisconnect = null;
    this.got = []; // messages as written (tests)
  }

  static isSupported() {
    return true;
  }

  get label() {
    return t('connect.sim');
  }

  get name() {
    return this.constructor.kind === 'double' ? 'Double Motor (sim)' : 'Single Motor (sim)';
  }

  async open() {
    const n = this.constructor.kind === 'double' ? 2 : 1;
    this.world = fieldBrick(this.robot, n);
    // the Double Motor's two motors face each other: forward is the left one counterclockwise (lib/robots.js coralCar)
    this.world.drive = { ...this.world.drive, left: 0, right: n - 1, dirLeft: n === 2 ? -1 : 1, dirRight: 1, synced: null };
    this.world.start();
    this.period = 0;
    this.turning = new Set();
  }

  _reply(...bytes) {
    setTimeout(() => this.onnotify?.(Uint8Array.from(bytes)), 5);
  }

  notification() {
    const recs = [0, 100, 0];
    const m = this.world.motors;
    if (this.constructor.kind === 'double') {
      const yaw = Math.round((this.world.robot.heading * 180) / Math.PI);
      const imu = new Uint8Array(21);
      const dv = new DataView(imu.buffer);
      imu[0] = 1;
      dv.setInt16(3, ((yaw % 360) + 540) % 360 - 180, true);
      recs.push(...imu);
    }
    m.forEach((mo, i) => {
      const r = new Uint8Array(13);
      const dv = new DataView(r.buffer);
      r[0] = 10;
      r[1] = 1 << i;
      r[2] = mo.run ? 1 : 0;
      // after the type byte: mask, state, absolute u16, power i16, speed i8, position i32, gesture
      dv.setInt16(5, mo.run ? mo.power : 0, true);
      dv.setInt8(7, mo.run ? mo.power : 0);
      dv.setInt32(8, Math.round(mo.rot), true);
      r[12] = 0xff;
      recs.push(...r);
    });
    return Uint8Array.of(MSG.NOTIFICATION, ...u16(recs.length), ...recs);
  }

  _tick() {
    const m = this.world.motors;
    for (const i of [...this.turning]) {
      if (!m[i].run) {
        this.turning.delete(i);
        this._reply(MSG.RUN_DEGREES_DONE, 1 << i, 0);
      }
    }
    this.onnotify?.(this.notification());
  }

  async send(bytes) {
    this.got.push(Array.from(bytes));
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const m = this.world.motors;
    const each = (mask, fn) => m.forEach((mo, i) => mask & (1 << i) && fn(mo, i));
    let speed = {};
    for (let i = 0; i < bytes.length; ) {
      const id = bytes[i];
      if (id === MSG.INFO) {
        this._reply(MSG.INFO_REPLY, 3, 2); // RPC 2.3
        i += 1;
      } else if (id === MSG.NOTIFY_ON) {
        clearInterval(this._timer);
        const ms = dv.getUint16(i + 1, true);
        if (ms) this._timer = setInterval(() => this._tick(), ms);
        this._reply(41, 0);
        i += 3;
      } else if (id === MSG.LIGHT) i += 4;
      else if (id === MSG.BEEP) i += 5;
      else if (id === MSG.STOP_SOUND) i += 1;
      else if (id === MSG.END_STATE) i += 3;
      else if (id === MSG.SPEED) {
        each(bytes[i + 1], (_, k) => (speed[k] = dv.getInt8(i + 2)));
        i += 3;
      } else if (id === MSG.RUN) {
        const dir = bytes[i + 2] ? -1 : 1;
        each(bytes[i + 1], (mo, k) => Object.assign(mo, { power: dir * (speed[k] ?? 50), run: 0x20, limit: 0, tacho: 0 }));
        i += 3;
      } else if (id === MSG.RUN_DEGREES) {
        const deg = dv.getInt32(i + 2, true);
        const dir = bytes[i + 6] ? -1 : 1;
        each(bytes[i + 1], (mo, k) => {
          Object.assign(mo, { power: dir * (speed[k] ?? 50), run: 0x20, limit: Math.abs(deg), tacho: 0 });
          this.turning.add(k);
        });
        i += 7;
      } else if (id === MSG.STOP) {
        each(bytes[i + 1], (mo, k) => {
          Object.assign(mo, { power: 0, run: 0, limit: 0 });
          if (this.turning.delete(k)) this._reply(MSG.RUN_DEGREES_DONE, 1 << k, 1);
        });
        i += 2;
      } else break; // something the simulator doesn't know: its length neither
    }
  }

  async close() {
    clearInterval(this._timer);
    for (const mo of this.world?.motors ?? []) Object.assign(mo, { power: 0, run: 0, limit: 0 });
    this.world?.stop();
  }
}

export class CoralSingleSimTransport extends CoralSimTransport {
  static kind = 'single';
}
