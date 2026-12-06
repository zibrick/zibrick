// Xiaomi Mi Robot Builder (the "Rover" kit, controller MTJQR01 and look-alikes).
//
// Bluetooth LE, Nordic UART service: we write to RX, the robot notifies on TX.
// Every packet is 20 bytes:
//   [0] 0x55  [1] group  [2] type  [3] command  [4..17] data
//   [18] XOR of bytes 0..17   [19] 0xAA
// Known commands (from the open-source mi-robot-web-controller, MIT; not
// verified on hardware yet — the Brick tab shows a packet log for checking):
//   connect   55 01 01 00
//   drive     55 02 02 00 [left] 00 [right]   0..255, 128 = stop
//   sound     55 02 02 02 [n]                 n = 1..36
//   volume    55 02 03 00 [v]                 v = 0..15
//   PID       55 03 00 03 [angleP] [angleD]   balancing gains (0 = no balancing: Rover)
//             55 03 00 05 [speedP] [speedI]
//             55 03 00 07                     save gains to flash (we don't: set per session)
// Driving is a stream: the robot expects the current wheel values to be
// repeated (a few times a second), so a lost packet doesn't leave it running.

import { t } from '../i18n/index.js';
import { SimBrick, SimTransport } from './simulator.js';

export const NUS_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const NUS_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'; // we write
export const NUS_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'; // robot notifies
export const NAME_PREFIXES = ['Mi', 'Robot', 'Mitu', 'JM'];
export const SOUND_COUNT = 36;
/** Balancing gains of the self-balancing build (the Rover runs with zeros). */
export const BALANCE_PID = { angleP: 50, angleD: 30, speedP: 40, speedI: 20 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
export const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');

/** A 20-byte packet from its first bytes (0x55 header included). */
export function miPacket(head) {
  const p = new Uint8Array(20);
  p.set(head.slice(0, 18));
  let x = 0;
  for (let i = 0; i < 18; i++) x ^= p[i];
  p[18] = x;
  p[19] = 0xaa;
  return p;
}

export const isValidPacket = (p) => p.length === 20 && p[0] === 0x55 && p[19] === 0xaa && p.slice(0, 18).reduce((x, b) => x ^ b, 0) === p[18];

/** Motor power -100..100 → wheel byte 0..255 (128 = stop). */
export const powerToByte = (power) => clamp(128 + (clamp(power, -100, 100) / 100) * 127, 0, 255);
export const byteToPower = (b) => Math.round(((b - 128) / 127) * 100);

export const PACKETS = {
  connect: () => miPacket([0x55, 0x01, 0x01, 0x00]),
  drive: (left, right) => miPacket([0x55, 0x02, 0x02, 0x00, powerToByte(left), 0x00, powerToByte(right)]),
  sound: (n) => miPacket([0x55, 0x02, 0x02, 0x02, clamp(n, 1, SOUND_COUNT)]),
  pidAngle: (p, d) => miPacket([0x55, 0x03, 0x00, 0x03, clamp(p, 0, 255), clamp(d, 0, 255)]),
  pidSpeed: (p, i) => miPacket([0x55, 0x03, 0x00, 0x05, clamp(p, 0, 255), clamp(i, 0, 255)]),
  volume: (percent) => miPacket([0x55, 0x02, 0x03, 0x00, clamp((clamp(percent, 0, 100) * 15) / 100, 0, 15)]),
};

/** Web Bluetooth link to the robot's Nordic UART service. */
export class BleUartTransport {
  constructor() {
    this.onmessage = null;
    this.ondisconnect = null;
    this.device = null;
    this.rx = null;
  }

  static isSupported() {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  }

  get label() {
    return 'Bluetooth LE';
  }

  get name() {
    return this.device?.name || 'Mi Robot';
  }

  async open() {
    this.device = await navigator.bluetooth.requestDevice({
      filters: [...NAME_PREFIXES.map((namePrefix) => ({ namePrefix })), { services: [NUS_SERVICE] }],
      optionalServices: [NUS_SERVICE],
    });
    // the browser hands out the same device object on the next connect: an old listener
    // left on it would report this link's end to the next one
    this._onGone = () => {
      this.device?.removeEventListener('gattserverdisconnected', this._onGone);
      this.ondisconnect?.();
    };
    this.device.addEventListener('gattserverdisconnected', this._onGone);
    const server = await this.device.gatt.connect();
    const service = await server.getPrimaryService(NUS_SERVICE);
    this.rx = await service.getCharacteristic(NUS_RX);
    const tx = await service.getCharacteristic(NUS_TX);
    tx.addEventListener('characteristicvaluechanged', (e) => {
      const v = e.target.value;
      this.onmessage?.(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice());
    });
    await tx.startNotifications();
  }

  async send(bytes) {
    if (this.rx.writeValueWithoutResponse) {
      try {
        return await this.rx.writeValueWithoutResponse(bytes);
      } catch (e) {
        if (e.name === 'NetworkError') throw e; // link gone
      }
    }
    return this.rx.writeValue(bytes);
  }

  async close() {
    this.device?.removeEventListener('gattserverdisconnected', this._onGone);
    if (this.device?.gatt.connected) this.device.gatt.disconnect();
  }
}

/** Simulated Rover on the same field as the NXT simulator (two wheels, ports A/B). */
export class MiSimTransport {
  constructor() {
    this.onmessage = null;
    this.ondisconnect = null;
  }

  static isSupported() {
    return true;
  }

  get label() {
    return t('connect.sim');
  }

  get name() {
    return 'Mi Rover (sim)';
  }

  async open() {
    if (!SimTransport.brick) SimTransport.brick = new SimBrick();
    this.brick = SimTransport.brick;
    this.brick.start();
    // like the real controller: a status packet now and then (battery byte)
    this._status = setInterval(() => this.onmessage?.(miPacket([0x55, 0x01, 0x02, 0x00, 87])), 3000);
  }

  async send(p) {
    if (!isValidPacket(p)) throw new Error('bad packet');
    if (p[1] === 0x02 && p[2] === 0x02 && p[3] === 0x00) {
      // the field moves the robot from motor power; Rover: A = left, B = right
      [p[4], p[6]].forEach((b, i) => {
        const m = this.brick.motors[i];
        m.power = byteToPower(b);
        m.run = m.power ? 0x20 : 0;
        m.mode = m.power ? 1 : 0;
      });
    } else if (p[1] === 0x02 && p[2] === 0x02 && p[3] === 0x02) {
      this.brick.tones.push({ sound: p[4], t: performance.now() });
      if (this.brick.tones.length > 50) this.brick.tones.shift();
    }
  }

  async close() {
    clearInterval(this._status);
    for (const m of this.brick?.motors ?? []) Object.assign(m, { power: 0, run: 0, mode: 0 });
    this.brick?.stop();
  }
}

/** The robot client (see the client contract in lib/bricks/registry.js). */
export class MiRobot {
  constructor(transport) {
    this.t = transport;
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.traffic = []; // last packets both ways, for the Brick tab
    this.soundCount = SOUND_COUNT;
    this.power = [0, 0]; // left (A), right (B)
    this._chain = Promise.resolve();
    this._queued = 0;
    this._lastDrive = 0;
    this._drivePending = null;
    this._timer = null;
    transport.onmessage = (m) => this._log('rx', m);
    transport.ondisconnect = () => {
      this._cleanup();
      this.ondisconnect?.();
    };
  }

  _log(dir, bytes) {
    this.traffic.push({ dir, hex: toHex(bytes), at: Date.now() });
    if (this.traffic.length > 200) this.traffic.splice(0, this.traffic.length - 200);
  }

  /** Packets go out one at a time; drive refreshes are dropped when the link is busy. */
  _write(packet, { droppable = false } = {}) {
    if (droppable && this._queued > 2) return Promise.resolve();
    this._queued++;
    const p = this._chain.then(() => {
      this._log('tx', packet);
      return this.t.send(packet);
    });
    this._chain = p.catch(() => {}).finally(() => this._queued--);
    return p;
  }

  async connect() {
    await this.t.open();
    await this._write(PACKETS.connect());
    // keep the wheel values flowing: often while moving, slowly while standing
    this._timer = setInterval(() => {
      const moving = this.power.some(Boolean);
      if (performance.now() - this._lastDrive >= (moving ? 100 : 400)) this._sendDrive(true);
    }, 50);
  }

  async disconnect() {
    try {
      await this.stopAllMotors();
    } catch {}
    this._cleanup();
    await this.t.close();
  }

  _cleanup() {
    clearInterval(this._timer);
    this._timer = null;
  }

  _sendDrive(droppable = false) {
    this._lastDrive = performance.now();
    return this._write(PACKETS.drive(this.power[0], this.power[1]), { droppable });
  }

  /** Port 0 = left wheel (A), 1 = right wheel (B). Both sides set in one tick go out as one packet. */
  setMotor(port, power) {
    if (port !== 0 && port !== 1) return Promise.resolve();
    this.power[port] = clamp(power, -100, 100);
    this._drivePending ??= Promise.resolve().then(() => {
      this._drivePending = null;
      return this._sendDrive();
    });
    return this._drivePending;
  }

  async stopAllMotors() {
    this.power = [0, 0];
    await this._sendDrive();
    await sleep(20);
    await this._sendDrive(); // twice: BLE writes without response can get lost
  }

  playSound(n) {
    return this._write(PACKETS.sound(n));
  }

  /** Self-balancing build on/off (sets the controller's balancing gains, not saved). */
  async setBalancing(on) {
    const g = on ? BALANCE_PID : { angleP: 0, angleD: 0, speedP: 0, speedI: 0 };
    await this._write(PACKETS.pidAngle(g.angleP, g.angleD));
    await this._write(PACKETS.pidSpeed(g.speedP, g.speedI));
  }

  setVolume(percent) {
    return this._write(PACKETS.volume(percent));
  }

  async getDeviceInfo() {
    return { name: this.t.name };
  }
}
