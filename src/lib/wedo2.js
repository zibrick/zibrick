// LEGO Education WeDo 2.0 Smart Hub (45301), Bluetooth LE, LEGO's own firmware.
// The protocol is older than Powered Up: separate GATT characteristics instead of
// one message stream. Bytes as in node-poweredup (MIT), src/hubs/wedo2smarthub.ts
// and src/devices/*.ts.
//
//   service 1523: 1527 attached devices (notify), 1526 button (notify), 1524 name (write)
//   service 4f0e: 1560 sensor values (notify), 1563 input format (write), 1565 output (write)
//   battery_service / 2a19: battery level
// Ports: 1 = A, 2 = B; inside: 3 current, 4 voltage, 5 piezo, 6 light.
// Devices: 1 motor (no rotation sensor), 34 tilt sensor, 35 motion sensor.
import { t } from '../i18n/index.js';
import { SimBrick, SimTransport } from './simulator.js';

const wedo = (n) => `0000${n}-1212-efde-1523-785feabcd123`;
export const WEDO_HUB = wedo('1523');
export const WEDO_IO = wedo('4f0e');
export const CHAR = {
  name: wedo('1524'),
  button: wedo('1526'),
  port: wedo('1527'),
  sensor: wedo('1560'),
  input: wedo('1563'),
  output: wedo('1565'),
};
export const WEDO_DEVICE = { MOTOR: 1, TILT: 34, MOTION: 35 };
export const WEDO_PORTS = [1, 2]; // A, B
export const PIEZO_PORT = 5;
export const LIGHT_PORT = 6;
export const NAME_MAX = 14;
const BRAKE = 127;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
const u16 = (v) => [v & 0xff, (v >> 8) & 0xff];

export const REQ = {
  // [port][0x01][0x02][power as int8]: 0 = float, 127 = brake
  motor: (port, power) => Uint8Array.of(port, 0x01, 0x02, power & 0xff),
  // [0x01][0x02][port][device][mode][delta u32 = 1][unit 0 = raw][notify]
  subscribe: (port, device, mode, on = true) => Uint8Array.of(0x01, 0x02, port, device, mode, 0x01, 0, 0, 0, 0x00, on ? 1 : 0),
  tone: (hz, ms) => Uint8Array.of(PIEZO_PORT, 0x02, 0x04, ...u16(hz), ...u16(ms)),
  lightMode: () => Uint8Array.of(LIGHT_PORT, 0x17, 0x01, 0x01),
  lightColor: (color) => Uint8Array.of(LIGHT_PORT, 0x04, 0x01, color),
};

/** Motion sensor value (mode 0) → cm, as node-poweredup reads it. */
export const motionCm = (b) => b[2] + (b[3] === 1 ? 255 : 0);

/** Web Bluetooth: one method per characteristic kind. */
export class WedoBleTransport {
  constructor() {
    this.onnotify = null; // (kind, bytes)
    this.ondisconnect = null;
    this.device = null;
    this.chars = {};
  }

  static isSupported() {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  }

  get label() {
    return 'Bluetooth LE';
  }

  get name() {
    return this.device?.name || 'WeDo 2.0';
  }

  async open() {
    this.device = await navigator.bluetooth.requestDevice({ filters: [{ services: [WEDO_HUB] }], optionalServices: [WEDO_IO, 'battery_service'] });
    // the browser hands out the same device object on the next connect: an old listener
    // left on it would report this link's end to the next one
    this._onGone = () => {
      this.device?.removeEventListener('gattserverdisconnected', this._onGone);
      this.ondisconnect?.();
    };
    this.device.addEventListener('gattserverdisconnected', this._onGone);
    const server = await this.device.gatt.connect();
    const hub = await server.getPrimaryService(WEDO_HUB);
    const io = await server.getPrimaryService(WEDO_IO);
    for (const k of ['name', 'button', 'port']) this.chars[k] = await hub.getCharacteristic(CHAR[k]);
    for (const k of ['sensor', 'input', 'output']) this.chars[k] = await io.getCharacteristic(CHAR[k]);
    try {
      this.chars.battery = await (await server.getPrimaryService('battery_service')).getCharacteristic('battery_level');
    } catch {}
    for (const k of ['sensor', 'button', 'port']) {
      const c = this.chars[k];
      c.addEventListener('characteristicvaluechanged', (e) => {
        const v = e.target.value;
        this.onnotify?.(k, new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice());
      });
      await c.startNotifications(); // the hub then reports what is plugged in
    }
  }

  async write(kind, bytes) {
    const c = this.chars[kind];
    return c.writeValueWithResponse ? c.writeValueWithResponse(bytes) : c.writeValue(bytes);
  }

  async readBattery() {
    if (!this.chars.battery) return null;
    return (await this.chars.battery.readValue()).getUint8(0);
  }

  async close() {
    this.device?.removeEventListener('gattserverdisconnected', this._onGone);
    if (this.device?.gatt.connected) this.device.gatt.disconnect();
  }
}

/** The WeDo 2.0 hub (see the client contract in lib/bricks/registry.js). Ports 0, 1 = A, B. */
export class WedoHub {
  constructor(transport) {
    this.t = transport;
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.traffic = [];
    this.devices = new Map(); // hub port → { type, mode, value: bytes }
    this.button = 0;
    this.name = null;
    this._chain = Promise.resolve();
    this._waiters = [];
    transport.onnotify = (kind, bytes) => this._notify(kind, bytes);
    transport.ondisconnect = () => this.ondisconnect?.();
  }

  _log(dir, kind, bytes) {
    this.traffic.push({ dir, hex: `${kind}: ${toHex(bytes)}`, at: Date.now() });
    if (this.traffic.length > 200) this.traffic.splice(0, this.traffic.length - 200);
  }

  _write(kind, bytes) {
    const p = this._chain.then(() => {
      this._log('tx', kind, bytes);
      return this.t.write(kind, bytes);
    });
    this._chain = p.catch(() => {});
    return p;
  }

  _notify(kind, b) {
    this._log('rx', kind, b);
    if (kind === 'port') {
      if (b[1]) this.devices.set(b[0], { type: b[3], mode: null, value: null });
      else this.devices.delete(b[0]);
    } else if (kind === 'button') this.button = b[0];
    else if (kind === 'sensor') {
      const d = this.devices.get(b[1]);
      if (d) d.value = b;
    }
    for (const w of [...this._waiters]) if (w.test()) w.done();
  }

  _until(test, ms) {
    if (test()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const w = { test, done: () => (clearTimeout(timer), this._waiters.splice(this._waiters.indexOf(w), 1), resolve(true)) };
      const timer = setTimeout(() => (this._waiters.splice(this._waiters.indexOf(w), 1), resolve(false)), ms);
      this._waiters.push(w);
    });
  }

  async connect() {
    await this.t.open();
    await this._until(() => this.devices.size > 0, 1200); // the attached devices arrive by themselves
    await new Promise((r) => setTimeout(r, 150)); // one message per port: let the others come
    this.name = this.t.name;
    await this._write('input', REQ.lightMode()).catch(() => {});
  }

  async disconnect() {
    try {
      await this.stopAllMotors();
    } catch {}
    await this.t.close();
  }

  async getDeviceInfo() {
    return { name: this.name || this.t.name };
  }

  // ---- motors (no rotation sensors)
  async setMotor(port, power) {
    const id = WEDO_PORTS[port];
    if (this.devices.get(id)?.type !== WEDO_DEVICE.MOTOR) return;
    power = clamp(power, -100, 100);
    return this._write('output', REQ.motor(id, power || BRAKE));
  }

  async stopAllMotors() {
    for (const id of WEDO_PORTS) if (this.devices.get(id)?.type === WEDO_DEVICE.MOTOR) await this._write('output', REQ.motor(id, BRAKE));
  }

  // ---- sensors
  sensorType(port) {
    return this.devices.get(WEDO_PORTS[port])?.type ?? null;
  }

  /** Latest value bytes of a sensor in `mode` (subscribes on first use). */
  async readSensor(port, type, mode = 0) {
    const id = WEDO_PORTS[port];
    const d = this.devices.get(id);
    if (d?.type !== type) return null;
    if (d.mode !== mode) {
      d.mode = mode;
      d.value = null;
      await this._write('input', REQ.subscribe(id, type, mode));
      await this._until(() => d.value != null, 500);
    }
    return d.value;
  }

  async detectSensor(port) {
    const type = this.sensorType(port);
    if (type === WEDO_DEVICE.MOTION) return ['ultrasonic'];
    if (type === WEDO_DEVICE.TILT) return ['tilt'];
    return type == null ? ['none'] : [];
  }

  // ---- hub
  async playTone(hz, ms) {
    await this._write('output', REQ.tone(clamp(hz, 1, 20000), clamp(ms, 1, 65535)));
  }

  stopSound() {
    return this._write('output', REQ.tone(1, 1));
  }

  setLedColor(color) {
    return this._write('output', REQ.lightColor(color));
  }

  getBatteryPct() {
    return this.t.readBattery();
  }

  async setBrickName(name) {
    this.name = name.slice(0, NAME_MAX);
    const bytes = new TextEncoder().encode(this.name);
    // node-poweredup sends it twice: "sometimes the first time doesn't take"
    await this._write('name', bytes);
    await this._write('name', bytes);
  }
}

// ---------------------------------------------------------------- simulator

/**
 * A simulated hub on the shared field. By default two motors (A left, B right) drive
 * the robot; `devices` can put the motion sensor on a port instead (tests).
 */
export class WedoSimTransport {
  static devices = { 1: WEDO_DEVICE.MOTOR, 2: WEDO_DEVICE.MOTOR };

  constructor() {
    this.onnotify = null;
    this.ondisconnect = null;
    this.devices = { ...this.constructor.devices };
    this.subs = new Map();
    this.name = 'WeDo 2.0 (sim)';
  }

  static isSupported() {
    return true;
  }

  get label() {
    return t('connect.sim');
  }

  async open() {
    if (!SimTransport.brick) SimTransport.brick = new SimBrick({ motors: 3 });
    this.world = SimTransport.brick;
    this.world.drive = { ...this.world.drive, left: 0, right: 1, dirLeft: 1, dirRight: 1, synced: null };
    this.world.start();
    for (const [port, type] of Object.entries(this.devices)) this._send('port', [Number(port), 1, 0, type, 0, 0]);
    this._timer = setInterval(() => {
      for (const [port] of this.subs) {
        if (this.devices[port] === WEDO_DEVICE.MOTION) {
          const cm = Math.min(255, Math.round(this.world.wallDistance()));
          this._send('sensor', [0x02, port, cm, 0]);
        }
      }
    }, 50);
  }

  _send(kind, bytes) {
    setTimeout(() => this.onnotify?.(kind, Uint8Array.from(bytes)), 2);
  }

  async write(kind, b) {
    if (kind === 'input' && b[0] === 0x01 && b[1] === 0x02) {
      if (b[10]) this.subs.set(b[2], b[4]);
      else this.subs.delete(b[2]);
    } else if (kind === 'output' && WEDO_PORTS.includes(b[0]) && b[2] === 0x02) {
      const power = new Int8Array([b[3]])[0];
      const brake = power === BRAKE || power === 0;
      Object.assign(this.world.motors[b[0] - 1], { power: brake ? 0 : power, run: brake ? 0 : 0x20, limit: 0, tacho: 0 });
    } else if (kind === 'output' && b[0] === PIEZO_PORT) this.lastTone = [b[3] | (b[4] << 8), b[5] | (b[6] << 8)];
    else if (kind === 'name') this.name = new TextDecoder().decode(b);
  }

  async readBattery() {
    return 76;
  }

  async close() {
    clearInterval(this._timer);
    for (const m of this.world?.motors ?? []) Object.assign(m, { power: 0, run: 0, limit: 0 });
    this.world?.stop();
  }
}
