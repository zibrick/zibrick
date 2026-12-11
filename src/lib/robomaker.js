// Clementoni RoboMaker START (Scienza & Gioco 19132: builds X1 Drawer, X2 Elevator, X3 Analyzer).
//
// Bluetooth LE, name "XSTROBOT". Nothing is published by Clementoni: the facts below come from one
// reverse-engineering write-up (antoniovalentini.com, "Reverse engineer a Clementoni Robot"), read
// from the official app's traffic; not tried on a robot here. UUIDs: ab210776-333a-666b-2018-bdc2924135XX.
//   service c0: motors, eyes, notifications
//     c1  motors, 6 bytes: [dir, speed, 0xFA] for motor 1, then motor 2
//         dir 01 forward, 02 backward, 00 00 stop; a motor runs until it gets a stop
//         (only FF was seen as the 2nd byte: that it is the speed is a guess)
//     c2  eye lights, 1 byte: 0x10 both off, 0x11 / 0x12 one, 0x13 both
//     b1  notifies the robot's own buttons (1 byte), b2 the light sensor (6 bytes, not decoded)
//   service a0: sounds (ADPCM uploads) — not used
// Because a motor keeps running on its own, every change is sent and a stop is sent twice.

import { t } from '../i18n/index.js';
import { fieldBrick } from './simulator.js';
import { BleTransport, subscribe, writeFast } from './ble.js';

const uuid = (xx) => `ab210776-333a-666b-2018-bdc2924135${xx}`;
export const RM_SERVICE = uuid('c0');
export const RM_MOTORS = uuid('c1');
export const RM_EYES = uuid('c2');
export const RM_BUTTONS = uuid('b1');
export const RM_SOUND_SERVICE = uuid('a0');
export const RM_NAME = 'XSTROBOT';
export const EYES = { off: 0x10, left: 0x11, right: 0x12, both: 0x13 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');

/** Power −100..100 of one motor → its 3 bytes. */
export function motorBytes(power) {
  const p = clamp(power, -100, 100);
  if (!p) return [0x00, 0x00, 0xfa];
  return [p > 0 ? 0x01 : 0x02, clamp((Math.abs(p) * 255) / 100, 1, 255), 0xfa];
}
export const motorsPacket = (a, b) => new Uint8Array([...motorBytes(a), ...motorBytes(b)]);

/** The 3 bytes of one motor → power −100..100. */
export function motorPower(bytes) {
  if (bytes[0] !== 0x01 && bytes[0] !== 0x02) return 0;
  return (bytes[0] === 0x01 ? 1 : -1) * Math.round((bytes[1] / 255) * 100);
}

export class RoboMakerBleTransport extends BleTransport {
  static defaultName = 'RoboMaker';

  constructor() {
    super();
    this.onmessage = null;
  }

  requestOptions() {
    return { filters: [{ namePrefix: 'XST' }, { services: [RM_SERVICE] }], optionalServices: [RM_SERVICE, RM_SOUND_SERVICE] };
  }

  async setup(server) {
    const s = await server.getPrimaryService(RM_SERVICE);
    this.motors = await s.getCharacteristic(RM_MOTORS);
    this.eyes = await s.getCharacteristic(RM_EYES);
    // the robot's own buttons: only for the packet log (where they come from, for checking)
    try {
      await subscribe(await s.getCharacteristic(RM_BUTTONS), (b) => this.onmessage?.(b));
    } catch {}
  }

  send(what, bytes) {
    return writeFast(what === 'eyes' ? this.eyes : this.motors, bytes);
  }
}

/** Simulated robot on the shared field: motor 1 = left wheel, motor 2 = right. */
export class RoboMakerSimTransport {
  constructor({ robot = 1 } = {}) {
    this.robot = robot; // which robot on the field (stores/fleet.js)
    this.onmessage = null;
    this.ondisconnect = null;
    this.eyes = EYES.off;
  }

  static isSupported() {
    return true;
  }

  get label() {
    return t('connect.sim');
  }

  get name() {
    return 'RoboMaker (sim)';
  }

  async open() {
    this.brick = fieldBrick(this.robot);
    this.brick.start();
  }

  async send(what, bytes) {
    if (what === 'eyes') {
      if (bytes.length !== 1 || bytes[0] < 0x10 || bytes[0] > 0x13) throw new Error('bad eyes');
      this.eyes = bytes[0];
      return;
    }
    if (bytes.length !== 6 || bytes[2] !== 0xfa || bytes[5] !== 0xfa) throw new Error('bad motors');
    [bytes.slice(0, 3), bytes.slice(3, 6)].forEach((b, i) => {
      const m = this.brick.motors[i];
      m.power = motorPower(b);
      m.run = m.power ? 0x20 : 0;
      m.mode = m.power ? 1 : 0;
    });
  }

  async close() {
    for (const m of this.brick?.motors ?? []) Object.assign(m, { power: 0, run: 0, mode: 0 });
    this.brick?.stop();
  }
}

/** The robot client (see the client contract in lib/bricks/registry.js). */
export class RoboMaker {
  constructor(transport) {
    this.t = transport;
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.traffic = [];
    this.power = [0, 0];
    this.eyes = EYES.off;
    this._chain = Promise.resolve();
    this._pending = null;
    transport.onmessage = (m) => this._log('rx', m);
    transport.ondisconnect = () => this.ondisconnect?.();
  }

  _log(dir, bytes) {
    this.traffic.push({ dir, hex: toHex(bytes), at: Date.now() });
    if (this.traffic.length > 200) this.traffic.splice(0, this.traffic.length - 200);
  }

  /** One write at a time, in order. */
  _write(what, bytes) {
    const p = this._chain.then(() => {
      this._log('tx', bytes);
      return this.t.send(what, bytes);
    });
    this._chain = p.catch(() => {});
    return p;
  }

  async connect() {
    await this.t.open();
    await this.stopAllMotors();
    await this.setEyes(EYES.both); // a sign that the link works
  }

  async disconnect() {
    try {
      await this.stopAllMotors();
      await this.setEyes(EYES.off);
    } catch {}
    await this.t.close();
  }

  /** Port 0 = motor 1 (left), 1 = motor 2 (right). Both set in one tick go out as one write. */
  setMotor(port, power) {
    if (port !== 0 && port !== 1) return Promise.resolve();
    this.power[port] = clamp(power, -100, 100);
    this._pending ??= Promise.resolve().then(() => {
      this._pending = null;
      return this._write('motors', motorsPacket(...this.power));
    });
    return this._pending;
  }

  async stopAllMotors() {
    this.power = [0, 0];
    await this._write('motors', motorsPacket(0, 0));
    await sleep(20);
    await this._write('motors', motorsPacket(0, 0)); // the robot doesn't stop by itself
  }

  setEyes(code) {
    this.eyes = code;
    return this._write('eyes', new Uint8Array([code]));
  }

  async getDeviceInfo() {
    return { name: this.t.name };
  }
}
