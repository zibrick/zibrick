// LEGO Education WeDo 1.0 USB hub (9581, USB 0694:0003), a plain HID device: WebHID.
// Facts from the ev3dev Linux driver (lego-linux-drivers/wedo, read, not copied) and
// node-wedo (MIT):
//   output report (id 0), 8 bytes: [control bits, motor A, motor B, 0, 0, 0, 0, 0]
//     control bit 6 (0x40) = high power; motor = int8, −127..127, 0 = coast, 0x80 = brake.
//     A light brick on a port takes the same byte as its brightness.
//   input report, 8 bytes, sent by itself all the time:
//     [status (bit 7 = outputs cut off), supply voltage (× 49 mV), A value, A type, B value, B type, …]
//   The type byte says what is plugged in (ranges below); while a port is driven it is not
//   reliable, so it is only read on an idle port.
// No speaker: tones are played by the browser.
import { t } from '../i18n/index.js';
import { fieldBrick } from './simulator.js';
import { playBrowserTone, stopBrowserTone } from './webaudio.js';

export const WEDO1_USB = { vendorId: 0x0694, productId: 0x0003 };
const HIGH_POWER = 0x40;
const BRAKE = 0x80;
// the motor doesn't turn at low values: power 1..100 % is spread over 27..127
const DEAD = 27;

/** What the type byte of a port says is plugged in (upper bounds of the ranges). */
export function wedo1Kind(id) {
  if (id <= 9) return 'short';
  if (id <= 27) return 'other';
  if (id <= 47) return 'tilt';
  if (id <= 169) return 'other';
  if (id <= 190) return 'motion';
  if (id <= 211) return 'light';
  if (id <= 224) return 'other';
  if (id <= 233) return 'none';
  if (id <= 246) return 'motor';
  return 'short';
}

/** −100..100 % → the motor byte. */
export function wedo1Power(p) {
  p = Math.max(-100, Math.min(100, Math.round(Number(p) || 0)));
  if (!p) return 0;
  const v = Math.round(DEAD + (Math.abs(p) * (127 - DEAD)) / 100);
  return (p > 0 ? v : -v) & 0xff;
}

// the motion sensor's raw value → cm (measured points, straight lines between them)
const MOTION_CM = [[68, 0], [69, 5.3], [71, 6.5], [100, 7.5], [130, 10], [150, 11], [180, 15], [191, 17], [200, 24.5], [205, 30.5], [208, 39], [210, 46]];
export function wedo1Cm(raw) {
  if (raw <= MOTION_CM[0][0]) return 0;
  for (let i = 1; i < MOTION_CM.length; i++) {
    const [x1, y1] = MOTION_CM[i];
    if (raw <= x1) {
      const [x0, y0] = MOTION_CM[i - 1];
      return Math.round(y0 + ((raw - x0) * (y1 - y0)) / (x1 - x0));
    }
  }
  return 255; // nothing in front
}

// the tilt sensor's raw value → 0 level, 1 back, 2 right, 3 forward, 4 left
export const TILT_ARROWS = ['•', '↓', '→', '↑', '←'];
export function wedo1Tilt(raw) {
  if (raw <= 48) return 1;
  if (raw <= 99) return 2;
  if (raw <= 153) return 0;
  if (raw <= 204) return 3;
  return 4;
}

/** WebHID link: sends output reports, hands every input report to onreport. */
export class Wedo1HidTransport {
  constructor() {
    this.onreport = null;
    this.ondisconnect = null;
    this.device = null;
  }

  static isSupported() {
    return typeof navigator !== 'undefined' && 'hid' in navigator;
  }

  get label() {
    return 'USB (WebHID)';
  }

  get name() {
    return this.device?.productName || 'WeDo';
  }

  async open() {
    const [device] = await navigator.hid.requestDevice({ filters: [WEDO1_USB] });
    if (!device) throw new DOMException('No device selected', 'NotFoundError');
    this.device = device;
    if (!device.opened) await device.open();
    // the same HIDDevice comes back on the next connect: the listeners go away in close()
    this._onReport = (e) => {
      const v = e.data;
      if (v.byteLength >= 6) this.onreport?.(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice());
    };
    device.addEventListener('inputreport', this._onReport);
    // unplugged: nobody calls close() after a lost link, so the listeners go here
    this._onGone = (e) => {
      if (e.device !== this.device) return;
      this.close();
      this.ondisconnect?.();
    };
    navigator.hid.addEventListener('disconnect', this._onGone);
  }

  send(bytes) {
    return this.device.sendReport(0, bytes);
  }

  async close() {
    navigator.hid?.removeEventListener('disconnect', this._onGone);
    this.device?.removeEventListener('inputreport', this._onReport);
    await this.device?.close().catch(() => {});
  }
}

/** The WeDo 1.0 hub (client contract: lib/bricks/registry.js). Ports 0, 1 = A, B. */
export class Wedo1Hub {
  constructor(transport) {
    this.t = transport;
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.traffic = [];
    this.out = [0, 0]; // motor bytes
    this.kinds = [null, null]; // what is plugged in, read while the port is idle
    this.values = [0, 0];
    this.mv = null;
    this._lastRx = '';
    this._chain = Promise.resolve();
    this._waiters = [];
    transport.onreport = (b) => this._report(b);
    transport.ondisconnect = () => this.ondisconnect?.();
  }

  _log(dir, bytes) {
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
    // the hub reports all the time: log a report only when it changes
    if (dir === 'rx') {
      if (hex === this._lastRx) return;
      this._lastRx = hex;
    }
    this.traffic.push({ dir, hex, at: Date.now() });
    if (this.traffic.length > 200) this.traffic.splice(0, this.traffic.length - 200);
  }

  _report(b) {
    this._log('rx', b);
    this.mv = b[1] * 49;
    for (const port of [0, 1]) {
      this.values[port] = b[2 + port * 2];
      if (!this.out[port] || this.out[port] === BRAKE) this.kinds[port] = wedo1Kind(b[3 + port * 2]);
    }
    this._seen = true;
    for (const w of [...this._waiters]) w();
  }

  _send() {
    const bytes = Uint8Array.of(HIGH_POWER, this.out[0], this.out[1], 0, 0, 0, 0, 0);
    const p = this._chain.then(() => {
      this._log('tx', bytes);
      return this.t.send(bytes);
    });
    this._chain = p.catch(() => {});
    return p;
  }

  _nextReport(ms) {
    return new Promise((resolve) => {
      const done = () => (clearTimeout(timer), this._waiters.splice(this._waiters.indexOf(done), 1), resolve(true));
      const timer = setTimeout(() => (this._waiters.splice(this._waiters.indexOf(done), 1), resolve(false)), ms);
      this._waiters.push(done);
    });
  }

  async connect() {
    await this.t.open();
    await this._send(); // both outputs off
    await this._nextReport(800); // what is plugged in
  }

  async disconnect() {
    try {
      await this.stopAllMotors();
    } catch {}
    await this.t.close();
  }

  async getDeviceInfo() {
    return { name: this.t.name };
  }

  // ---- motors (no rotation sensors); a light brick on the port takes the power as brightness
  setMotor(port, power) {
    if (port !== 0 && port !== 1) return;
    const kind = this.kinds[port];
    if (kind === 'tilt' || kind === 'motion') return; // a sensor there: nothing to drive
    const v = wedo1Power(power) || BRAKE;
    if (v === this.out[port]) return;
    this.out[port] = v;
    return this._send();
  }

  stopAllMotors() {
    this.out = [BRAKE, BRAKE];
    return this._send();
  }

  // ---- sensors
  async readPort(port, kind) {
    if (this.kinds[port] !== kind) return null;
    return this.values[port];
  }

  async detectSensor(port) {
    const kind = this.kinds[port];
    if (kind === 'motion') return ['ultrasonic'];
    if (kind === 'tilt') return ['tilt'];
    return kind === 'none' || kind == null ? ['none'] : [];
  }

  async getBatteryMv() {
    return this.mv;
  }

  // ---- sound: the browser plays it
  playTone(hz, ms) {
    return playBrowserTone(hz, ms);
  }

  stopSound() {
    stopBrowserTone();
  }
}

// ---------------------------------------------------------------- simulator

/** A simulated hub on the shared field: motors on A (left) and B (right). */
export class Wedo1SimTransport {
  static types = [238, 238]; // motor, motor; 180 = motion sensor, 40 = tilt (tests)

  constructor({ robot = 1 } = {}) {
    this.robot = robot; // which robot on the field (stores/fleet.js)
    this.onreport = null;
    this.ondisconnect = null;
    this.types = [...this.constructor.types];
    this.name = 'WeDo (sim)';
  }

  static isSupported() {
    return true;
  }

  get label() {
    return t('connect.sim');
  }

  async open() {
    this.world = fieldBrick(this.robot, 3);
    this.world.drive = { ...this.world.drive, left: 0, right: 1, dirLeft: 1, dirRight: 1, synced: null };
    this.world.start();
    const report = () => {
      const port = (i) => {
        const kind = wedo1Kind(this.types[i]);
        if (kind === 'motion') {
          const cm = this.world.wallDistance();
          return [cm > 46 ? 215 : Math.round(68 + (cm / 46) * 142), this.types[i]];
        }
        return [kind === 'tilt' ? 130 : 0, this.types[i]];
      };
      this.onreport?.(Uint8Array.of(0, 160, ...port(0), ...port(1), 0, 0));
    };
    report();
    this._timer = setInterval(report, 50);
  }

  async send(b) {
    for (const i of [0, 1]) {
      if (wedo1Kind(this.types[i]) !== 'motor') continue;
      const v = new Int8Array([b[1 + i]])[0];
      const off = v === 0 || v === -128;
      const power = off ? 0 : Math.sign(v) * Math.round(((Math.abs(v) - DEAD) * 100) / (127 - DEAD));
      Object.assign(this.world.motors[i], { power, run: off ? 0 : 0x20, limit: 0, tacho: 0 });
    }
  }

  async close() {
    clearInterval(this._timer);
    for (const m of this.world?.motors ?? []) Object.assign(m, { power: 0, run: 0, limit: 0 });
    this.world?.stop();
  }
}
