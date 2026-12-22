// SBrick / SBrick Plus (Vengit, 2014–2024) and Circuit Cubes (Tenka): Bluetooth LE motor controllers
// without rotation sensors. Facts: tools/research/sbrick-circuitcubes-protocol.md.
//
//   SBrick — Vengit's own "SBrick BLE Protocol" rev. 26 (2020) and BrickController2 (MIT since 2025):
//     service 4dc591b0-857c-41de-b5f1-15abda665b0c, commands 02b8cbcc-0e25-4bda-8790-a15f53e6010f
//     (write; a reply is read back from the same characteristic); advertisement: company 0x0198
//     01 ch dir pwr — drive (dir 0 clockwise, pwr 0–255); 00 ch — brake; 0F 08 → battery, 2 bytes LE,
//       V = (raw >> 4) × 0.83875 / 127
//     ports A B C D are channels 0 2 1 3; a watchdog (0.5 s by default) stops the motors unless driving
//     goes again: the client repeats it every 0.25 s. The watchdog setting itself is never changed
//     (the SBrick keeps it in flash, for its other apps too).
//   Circuit Cubes — Nordic UART (6e400001…, write 6e400002 without response, notify 6e400003), name "Tenka…":
//     ASCII "+255a-064b+000c" (sign, 3 digits, channel a/b/c), "0" stops all, "b" → "3.73" (one Li-ion cell)
//     motors start at about 55 of 255: 1–100 % maps to 55–255 (made-by-simon/CircuitCubes, MIT; StePaRo, MIT)
// Not tried on a real SBrick or cube.
import { t } from '../i18n/index.js';
import { fieldBrick } from './simulator.js';
import { BleTransport, subscribe, writeAck, writeFast } from './ble.js';
import { playBrowserTone, stopBrowserTone } from './webaudio.js';

export const SBRICK_SERVICE = '4dc591b0-857c-41de-b5f1-15abda665b0c';
export const SBRICK_COMMANDS = '02b8cbcc-0e25-4bda-8790-a15f53e6010f';
export const VENGIT = 0x0198;
export const NUS_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const NUS_WRITE = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
export const NUS_NOTIFY = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';

/** SBrick port (A, B, C, D in the app) → its channel number. */
export const SBRICK_CHANNEL = [0, 2, 1, 3];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');

export const SBRICK = {
  /** power −100..100 → drive (or brake at 0) of one port */
  motor(port, power) {
    const ch = SBRICK_CHANNEL[port];
    if (!power) return Uint8Array.of(0x00, ch);
    return Uint8Array.of(0x01, ch, power < 0 ? 1 : 0, clamp((Math.abs(power) * 255) / 100, 0, 255));
  },
  battery: () => Uint8Array.of(0x0f, 0x08),
  /** the reply to 0F 08 → volts */
  volts(b) {
    if (!b || b.length < 2) return null;
    return (((b[0] | (b[1] << 8)) >> 4) * 0.83875) / 127;
  },
};

export const CUBES = {
  /** powers −100..100 of a, b, c → "+200a-150b+000c" (all three: BrickController2 saw a left-out channel keep turning), or "0" */
  motors(powers) {
    if (powers.every((p) => !p)) return '0';
    return powers
      .map((p, i) => {
        const v = p ? Math.round(55 + (Math.min(100, Math.abs(p)) * 200) / 100) : 0;
        return `${p < 0 ? '-' : '+'}${String(v).padStart(3, '0')}${'abc'[i]}`;
      })
      .join('');
  },
  /** "3.73" → % of one Li-ion cell (3.3 V empty, 4.2 V full) */
  batteryPct(text) {
    const v = parseFloat(text);
    return Number.isFinite(v) && v > 1 ? clamp(((v - 3.3) / 0.9) * 100, 0, 100) : null;
  },
};

// ---------------------------------------------------------------- client

/** One client for both: `kind` 'sbrick' (4 Power Functions ports) or 'cubes' (3 ports). */
export class MotorBox {
  constructor(transport, { kind = 'sbrick' } = {}) {
    this.t = transport;
    this.kind = kind;
    this.ports = kind === 'sbrick' ? 4 : 3;
    this.power = Array(this.ports).fill(0);
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.traffic = [];
    this._keep = null;
    this._battery = null; // Circuit Cubes: resolves with the next reply
  }

  _log(dir, bytes) {
    this.traffic.push({ dir, hex: toHex(bytes), at: Date.now() });
    if (this.traffic.length > 200) this.traffic.splice(0, this.traffic.length - 200);
  }

  async _write(bytes) {
    if (typeof bytes === 'string') bytes = new TextEncoder().encode(bytes);
    this._log('tx', bytes);
    await this.t.send(bytes);
  }

  async connect() {
    this.t.onnotify = (b) => {
      this._log('rx', b);
      if (b.length > 1) this._battery?.(new TextDecoder().decode(b).replace(/\0+$/, ''));
    };
    this.t.ondisconnect = () => {
      clearInterval(this._keep);
      this.ondisconnect?.();
    };
    await this.t.open();
    if (this.kind === 'cubes') await this._write('0');
  }

  async disconnect() {
    try {
      await this.stopAllMotors();
    } catch {}
    clearInterval(this._keep);
    this.t.ondisconnect = null;
    await this.t.close();
  }

  async getDeviceInfo() {
    return { name: this.t.name };
  }

  async setMotor(port, power) {
    if (port < 0 || port >= this.ports) throw new Error(`no port ${port}`);
    this.power[port] = clamp(power, -100, 100);
    if (this.kind === 'cubes') return this._write(CUBES.motors(this.power));
    await this._write(SBRICK.motor(port, this.power[port]));
    // the SBrick's watchdog stops everything 0.5 s after the last drive: drive again while anything turns
    if (this.power.some(Boolean)) this._keep ??= setInterval(() => this._driveAll().catch(() => {}), 250);
    else {
      clearInterval(this._keep);
      this._keep = null;
    }
  }

  async _driveAll() {
    for (let p = 0; p < this.ports; p++) if (this.power[p]) await this._write(SBRICK.motor(p, this.power[p]));
  }

  async stopAllMotors() {
    this.power.fill(0);
    clearInterval(this._keep);
    this._keep = null;
    if (this.kind === 'cubes') {
      await this._write('0');
      return this._write('0'); // once more: a lost "stop" is the one that matters
    }
    await this._write(Uint8Array.of(0x00, 0, 1, 2, 3)); // brake all four
  }

  /** SBrick: battery millivolts (6 × AA or a battery box). */
  async getBatteryMv() {
    await this._write(SBRICK.battery());
    const b = await this.t.read();
    if (b) this._log('rx', b);
    const v = SBRICK.volts(b);
    return v == null ? null : Math.round(v * 1000);
  }

  // no speaker: the browser plays tones
  playTone(hz, ms) {
    return playBrowserTone(hz, ms);
  }

  stopSound() {
    stopBrowserTone();
  }

  /** Circuit Cubes: charge of its cell, %. */
  async getBatteryPct() {
    const reply = new Promise((r) => (this._battery = r));
    await this._write('b');
    const text = await Promise.race([reply, sleep(1500).then(() => null)]);
    this._battery = null;
    return text == null ? null : CUBES.batteryPct(text);
  }
}

// ---------------------------------------------------------------- Web Bluetooth

export class SBrickBleTransport extends BleTransport {
  static defaultName = 'SBrick';

  requestOptions() {
    // the owner can rename it: the Vengit manufacturer data stays
    return { filters: [{ manufacturerData: [{ companyIdentifier: VENGIT }] }, { namePrefix: 'SBrick' }], optionalServices: [SBRICK_SERVICE] };
  }

  async setup(server) {
    this.char = await (await server.getPrimaryService(SBRICK_SERVICE)).getCharacteristic(SBRICK_COMMANDS);
  }

  send(bytes) {
    return writeAck(this.char, bytes);
  }

  async read() {
    const v = await this.char.readValue();
    return new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice();
  }
}

export class CircuitCubesBleTransport extends BleTransport {
  static defaultName = 'Circuit Cubes';

  constructor() {
    super();
    this.onnotify = null;
  }

  requestOptions() {
    // the same Nordic UART service as Mi Robot and micro:bit: only by the name
    return { filters: [{ namePrefix: 'Tenka' }], optionalServices: [NUS_SERVICE] };
  }

  async setup(server) {
    const svc = await server.getPrimaryService(NUS_SERVICE);
    this.char = await svc.getCharacteristic(NUS_WRITE);
    await subscribe(await svc.getCharacteristic(NUS_NOTIFY), (b) => this.onnotify?.(b));
  }

  send(bytes) {
    return writeFast(this.char, bytes);
  }
}

// ---------------------------------------------------------------- simulator

/** A simulated SBrick (kind 'sbrick') or Circuit Cube ('cubes'): port i = the field's motor i. */
export class MotorBoxSimTransport {
  static kind = 'sbrick';

  constructor({ robot = 1 } = {}) {
    this.robot = robot;
    this.onnotify = null;
    this.ondisconnect = null;
    this.reply = null;
    this.sent = []; // for tests
  }

  static isSupported() {
    return true;
  }

  get label() {
    return t('connect.sim');
  }

  get name() {
    return this.constructor.kind === 'sbrick' ? 'SBrick (sim)' : 'Circuit Cubes (sim)';
  }

  async open() {
    this.world = fieldBrick(this.robot, this.constructor.kind === 'sbrick' ? 4 : 3);
    this.world.drive = { ...this.world.drive, left: 0, right: 1, dirLeft: 1, dirRight: 1, synced: null };
    this.world.start();
  }

  _set(i, power) {
    Object.assign(this.world.motors[i], { power, run: power ? 0x20 : 0, limit: 0, tacho: 0 });
  }

  async send(bytes) {
    this.sent.push(Array.from(bytes));
    if (this.constructor.kind === 'cubes') {
      const s = new TextDecoder().decode(bytes);
      if (s === '0') this.world.motors.forEach((_, i) => this._set(i, 0));
      else if (s === 'b') setTimeout(() => this.onnotify?.(new TextEncoder().encode('3.96')), 5);
      else for (const [, sign, v, ch] of s.matchAll(/([+-])(\d{3})([abc])/g)) this._set('abc'.indexOf(ch), (sign === '-' ? -1 : 1) * Math.round(v > 0 ? ((v - 55) * 100) / 200 : 0));
      return;
    }
    const port = (ch) => SBRICK_CHANNEL.indexOf(ch);
    if (bytes[0] === 0x01) this._set(port(bytes[1]), (bytes[2] ? -1 : 1) * Math.round((bytes[3] * 100) / 255));
    else if (bytes[0] === 0x00) for (const ch of bytes.slice(1)) this._set(port(ch), 0);
    else if (bytes[0] === 0x0f) this.reply = Uint8Array.of(0x08 | ((1360 << 4) & 0xf0), (1360 << 4) >> 8); // ~9 V
  }

  async read() {
    return this.reply;
  }

  async close() {
    for (const mo of this.world?.motors ?? []) Object.assign(mo, { power: 0, run: 0, limit: 0 });
    this.world?.stop();
  }
}

export class CircuitCubesSimTransport extends MotorBoxSimTransport {
  static kind = 'cubes';
}
