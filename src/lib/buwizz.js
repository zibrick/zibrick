// BuWizz (Fortronik): a battery and a Bluetooth LE motor controller in one brick.
//
//   Checked against Fortronik's own documents "BuWizz 3 API" v3.22 and "BuWizz 2.0 API" v1.3.
//   BuWizz 3.0 Pro: 4 Powered Up ports (1–4, motors with rotation sensors) + 2 Power Functions
//   ports (A, B).
//     service 500592d1-74fb-4481-88b3-9919b1676e93, characteristic 50052901-… (write + notify)
//     0x31 + 4 × int32 LE (ports 1–4; −127..127 in the default "PU simple PWM" mode) + int8 A + int8 B
//       + brake flags (bit per port: slow decay, the motor holds) + LUT flags (0)  = 21 bytes
//     0x33 + 6 ramp-up + 6 ramp-down rates (0 = no ramp); 0x50 + 4 port modes (0x10 = PU simple PWM)
//     0x34 n: what a timeout does (0 = stop and brake); 0x35 s: connection watchdog, s seconds,
//       every 0x35 restarts it; when it runs out the BuWizz drops the link and stops the motors
//     status (notify, ~20 Hz): [0] 0x01, [1] flags (bits 3–4 battery level 0..3), [2] battery 9 + v·0.05 V,
//     [22 + 8i]: port i { type u8, speed s8, absolute u16, position 32-bit LE }
//   BuWizz 2.0: 4 Power Functions ports, no rotation sensors.
//     service 4e050000-74fb-4481-88b3-9919b1676e93, characteristic 000092d1-0000-1000-8000-00805f9b34fb
//     0x10 + 4 × int8 (−127..127) + brake flags; 0x11 n: power level (0 off after connecting, 1 slow, 2 normal, 3 fast, 4 LDCRS)
//     status (~25 Hz): [0] 0x00, [2] battery 3 + v·0.01 V; a second hardware revision swaps channels
//     1↔2, 3↔4 (BrickController2: its advertisement ends with 0x1E instead of 0x1B)
//   BrickController2 sends BuWizz 2 values halved; the official document gives the full range.
// Not tried on a real BuWizz.
import { t } from '../i18n/index.js';
import { SimBrick, SimTransport } from './simulator.js';
import { BleTransport, subscribe, writeFast } from './ble.js';

export const BW3_SERVICE = '500592d1-74fb-4481-88b3-9919b1676e93';
export const BW3_CHAR = '50052901-74fb-4481-88b3-9919b1676e93';
export const BW2_SERVICE = '4e050000-74fb-4481-88b3-9919b1676e93';
export const BW2_CHAR = '000092d1-0000-1000-8000-00805f9b34fb';
export const FORTRONIK = 0x054e; // Bluetooth company id in BuWizz advertisements

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
/** −100..100 % → −127..127 */
export const pwm = (power) => clamp((clamp(power, -100, 100) * 127) / 100, -127, 127);

/** Brake flags: a stopped port brakes (slow decay) instead of coasting, as a LEGO hub's stop does. */
const brakes = (values, n) => {
  let f = 0;
  for (let i = 0; i < n; i++) if (!values[i]) f |= 1 << i;
  return f;
};

export const REQ = {
  bw3Motors(values) {
    const b = new Uint8Array(21);
    const dv = new DataView(b.buffer);
    b[0] = 0x31;
    for (let i = 0; i < 4; i++) dv.setInt32(1 + i * 4, values[i] ?? 0, true);
    dv.setInt8(17, values[4] ?? 0);
    dv.setInt8(18, values[5] ?? 0);
    b[19] = brakes(values, 6);
    return b;
  },
  bw3ResetRamps: () => Uint8Array.of(0x33, ...new Array(12).fill(0)),
  bw3Modes: (mode = 0x10) => Uint8Array.of(0x50, mode, mode, mode, mode),
  bw3Timeout: (config = 0) => Uint8Array.of(0x34, config),
  bw3Watchdog: (seconds) => Uint8Array.of(0x35, seconds),
  bw2Motors(values, swapped = false) {
    const v = swapped ? [values[1], values[0], values[3], values[2]] : values;
    const b = (x) => (x ?? 0) & 0xff;
    return Uint8Array.of(0x10, b(v[0]), b(v[1]), b(v[2]), b(v[3]), brakes(v, 4));
  },
  bw2Level: (level) => Uint8Array.of(0x11, clamp(level, 1, 4)),
};

/** A BuWizz 3 status notification → { level 0..3, volts, positions[4] } or null. */
export function parseBw3Status(b) {
  if (b?.[0] !== 0x01 || b.length < 54) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return {
    level: (b[1] >> 3) & 3,
    volts: 9 + b[2] * 0.05,
    positions: [0, 1, 2, 3].map((i) => dv.getInt32(22 + 8 * i + 4, true)),
    types: [0, 1, 2, 3].map((i) => b[22 + 8 * i]),
  };
}

/** A BuWizz 2 status notification → { level, volts } or null. */
export function parseBw2Status(b) {
  if (b?.[0] !== 0x00 || b.length < 4) return null;
  return { level: (b[1] >> 3) & 3, volts: 3 + b[2] * 0.01 };
}

// ---------------------------------------------------------------- client

const WATCHDOG_S = 2;
const DEG_PER_SEC_AT_100 = 6 * 160; // a guess for turns by degrees on Power Functions ports (no sensor)

export class BuWizz {
  /** version 3: BuWizz 3.0 Pro, 2: BuWizz 2.0 */
  constructor(transport, { version = 3 } = {}) {
    this.t = transport;
    this.version = version;
    this.ports = version === 3 ? 6 : 4;
    this.power = Array(this.ports).fill(0); // −100..100 as set
    this.pos = [0, 0, 0, 0]; // positions from the status (ports 1–4 of BuWizz 3)
    this.zero = [0, 0, 0, 0];
    this.goal = Array(this.ports).fill(null); // a turn by degrees under way: { until, timer? }
    this.status = null;
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.traffic = [];
    this._dirty = false;
    this._pumping = null;
    this._firstStatus = null;
    this._watchdog = null;
  }

  _log(dir, bytes) {
    this.traffic.push({ dir, hex: toHex(bytes), at: Date.now() });
    if (this.traffic.length > 200) this.traffic.splice(0, this.traffic.length - 200);
  }

  async _write(bytes) {
    this._log('tx', bytes);
    await this.t.send(bytes);
  }

  _onNotify(b) {
    const s = this.version === 3 ? parseBw3Status(b) : parseBw2Status(b);
    if (!s) return;
    // the status comes ~20 times a second: log only every 20th
    this._n = (this._n ?? 0) + 1;
    if (this._n % 20 === 1) this._log('rx', b);
    this.status = s;
    if (s.positions) {
      this.pos = s.positions;
      this._checkGoals();
    }
    this._firstStatus?.();
  }

  async connect() {
    this.t.onnotify = (b) => this._onNotify(b);
    this.t.ondisconnect = () => {
      clearInterval(this._watchdog);
      this.ondisconnect?.();
    };
    const first = new Promise((r) => (this._firstStatus = r));
    await this.t.open();
    await Promise.race([first, sleep(2000)]);
    this._firstStatus = null;
    if (this.version === 3) {
      await this._write(REQ.bw3ResetRamps());
      await sleep(50);
      await this._write(REQ.bw3Modes(0x10));
      await sleep(50);
      // a frozen page or a lost phone stops the motors: the BuWizz drops the link 2 s after the last 0x35
      await this._write(REQ.bw3Timeout(0));
      await this._write(REQ.bw3Watchdog(WATCHDOG_S));
      this._watchdog = setInterval(() => this._write(REQ.bw3Watchdog(WATCHDOG_S)).catch(() => {}), 700);
    } else {
      await this._write(REQ.bw2Level(2)); // "normal", as BrickController2 starts
    }
    this.zero = [...this.pos];
  }

  async disconnect() {
    clearInterval(this._watchdog);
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
    const s = this.status;
    if (!s) return null;
    if (this.version === 2) return clamp(((s.volts - 3.3) / (4.2 - 3.3)) * 100, 0, 100);
    // BuWizz 3 reports a level 0..3 (and volts of its 2-cell pack)
    return [5, 30, 65, 100][s.level];
  }

  _frame() {
    const v = this.power.map(pwm);
    return this.version === 3 ? REQ.bw3Motors(v) : REQ.bw2Motors(v, this.t.swapped);
  }

  /** Send the newest motor values; writes are spaced so the BuWizz queue isn't flooded. */
  _pump() {
    this._dirty = true;
    this._pumping ??= (async () => {
      try {
        while (this._dirty) {
          this._dirty = false;
          await this._write(this._frame());
          await sleep(this.version === 3 ? 60 : 30);
        }
      } finally {
        this._pumping = null;
      }
    })();
    return this._pumping;
  }

  hasSensor(port) {
    return this.version === 3 && port < 4;
  }

  _checkGoals() {
    for (let p = 0; p < 4; p++) {
      const g = this.goal[p];
      if (g?.until != null && (this.power[p] > 0 ? this.pos[p] >= g.until : this.pos[p] <= g.until)) this._endGoal(p);
    }
  }

  _endGoal(p) {
    clearTimeout(this.goal[p]?.timer);
    this.goal[p] = null;
    this.power[p] = 0;
    this._pump();
  }

  /** power −100..100; degrees > 0: stop after that many degrees (by the rotation sensor, or by time on PF ports). */
  async setMotor(port, power, degrees = 0) {
    if (port < 0 || port >= this.ports) throw new Error(`no port ${port}`);
    clearTimeout(this.goal[port]?.timer);
    this.goal[port] = null;
    this.power[port] = clamp(power, -100, 100);
    if (degrees > 0 && power) {
      if (this.hasSensor(port)) this.goal[port] = { until: this.pos[port] + Math.sign(power) * degrees };
      else this.goal[port] = { timer: setTimeout(() => this._endGoal(port), (degrees / ((Math.abs(power) / 100) * DEG_PER_SEC_AT_100)) * 1000) };
    }
    await this._pump();
  }

  async getOutputState(port) {
    const sensor = this.hasSensor(port);
    return {
      power: this.power[port] ?? 0,
      runState: this.goal[port] ? 0x20 : 0,
      rotationCount: sensor ? this.pos[port] - this.zero[port] : 0,
    };
  }

  async resetMotorPosition(port) {
    if (this.hasSensor(port)) this.zero[port] = this.pos[port];
  }

  async stopAllMotors() {
    for (let p = 0; p < this.ports; p++) {
      clearTimeout(this.goal[p]?.timer);
      this.goal[p] = null;
    }
    this.power.fill(0);
    await this._pump();
    await this._write(this._frame()); // once more: a lost "stop" is the one that matters
  }
}

// ---------------------------------------------------------------- Web Bluetooth

export class BuWizzBleTransport extends BleTransport {
  static version = 3;
  static defaultName = 'BuWizz';

  constructor() {
    super();
    this.onnotify = null;
    this.char = null;
    this.swapped = false;
  }

  requestOptions() {
    const v3 = this.constructor.version === 3;
    const service = v3 ? BW3_SERVICE : BW2_SERVICE;
    // the name can be changed by the owner; the manufacturer data "BW" stays (both API documents)
    const filters = [{ services: [service] }, { namePrefix: 'BuWizz' }, { manufacturerData: [{ companyIdentifier: FORTRONIK, dataPrefix: Uint8Array.of(0x42, 0x57) }] }];
    return { filters, optionalServices: [service] };
  }

  async setup(server) {
    const v3 = this.constructor.version === 3;
    if (!v3) this.swapped = await this._revision2();
    const svc = await server.getPrimaryService(v3 ? BW3_SERVICE : BW2_SERVICE);
    this.char = await svc.getCharacteristic(v3 ? BW3_CHAR : BW2_CHAR);
    await subscribe(this.char, (b) => this.onnotify?.(b));
  }

  /** BuWizz 2, second hardware revision (channels swapped): its advertisement ends with 0x1E. */
  async _revision2() {
    const d = this.device;
    if (!d?.watchAdvertisements) return false;
    try {
      const got = new Promise((resolve) => {
        const on = (e) => {
          d.removeEventListener('advertisementreceived', on);
          const m = e.manufacturerData?.get(FORTRONIK);
          resolve(m && m.byteLength >= 4 ? m.getUint8(3) === 0x1e : false);
        };
        d.addEventListener('advertisementreceived', on);
      });
      await d.watchAdvertisements();
      return await Promise.race([got, sleep(1500).then(() => false)]);
    } catch {
      return false;
    } finally {
      d.unwatchAdvertisements?.();
    }
  }

  async send(bytes) {
    await writeFast(this.char, bytes);
  }
}

export class BuWizz2BleTransport extends BuWizzBleTransport {
  static version = 2;
}

// ---------------------------------------------------------------- simulator

/** A simulated BuWizz on the shared field: port i is the field's motor i. */
export class BuWizzSimTransport {
  static version = 3;

  constructor() {
    this.onnotify = null;
    this.ondisconnect = null;
    this.swapped = false;
  }

  static isSupported() {
    return true;
  }

  get label() {
    return t('connect.sim');
  }

  get name() {
    return `BuWizz ${this.constructor.version === 3 ? '3.0' : '2.0'} (sim)`;
  }

  async open() {
    if (!SimTransport.brick || SimTransport.brick.motors.length < 6) {
      const old = SimTransport.brick;
      SimTransport.brick = new SimBrick({ motors: 6 });
      if (old) Object.assign(SimTransport.brick.robot, old.robot);
    }
    this.world = SimTransport.brick;
    this.world.drive = { ...this.world.drive, left: 0, right: 1, dirLeft: 1, dirRight: 1, synced: null };
    this.world.start();
    this._timer = setInterval(() => this.onnotify?.(this.status()), 50);
  }

  status() {
    if (this.constructor.version === 2) return Uint8Array.of(0x00, 3 << 3, 110, 150);
    const b = new Uint8Array(54);
    const dv = new DataView(b.buffer);
    b[0] = 0x01;
    b[1] = 3 << 3;
    b[2] = 60; // 12 V
    for (let i = 0; i < 4; i++) {
      b[22 + 8 * i] = 0x2e; // a Technic L motor
      dv.setInt32(22 + 8 * i + 4, Math.round(this.world.motors[i].rot), true);
    }
    return b;
  }

  async send(bytes) {
    const m = this.world.motors;
    const set = (i, v) => Object.assign(m[i], { power: Math.round((v / 127) * 100), run: v ? 0x20 : 0, limit: 0, tacho: 0 });
    if (bytes[0] === 0x31) {
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let i = 0; i < 4; i++) set(i, dv.getInt32(1 + i * 4, true));
      set(4, dv.getInt8(17));
      set(5, dv.getInt8(18));
    } else if (bytes[0] === 0x10) {
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let i = 0; i < 4; i++) set(i, dv.getInt8(1 + i));
    }
  }

  async close() {
    clearInterval(this._timer);
    for (const mo of this.world?.motors ?? []) Object.assign(mo, { power: 0, run: 0, limit: 0 });
    this.world?.stop();
  }
}

export class BuWizz2SimTransport extends BuWizzSimTransport {
  static version = 2;
}
