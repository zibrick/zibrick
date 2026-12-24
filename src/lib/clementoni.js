// Clementoni robots that are told where to go, not how fast each wheel turns:
//   Evolution Robot and Cyber Robot. Both: Bluetooth LE service 0xFFF3, commands written to 0xFFF5,
//   notifications on 0xFFF4. Nothing is published by Clementoni; the facts come from people who read
//   the official apps' traffic (only facts are used, no code):
//
// Evolution Robot (name "Evolution-Robot"; hasselmm/QtEvoBot, muharremtac/evobot):
//   6 bytes, sent every 100 ms: 58 [move] [byte2] [byte3] [sound] [eyes]
//   pause (idle / stop)  58 11 40 40 00 00
//   move  forward 01..04, backward 05..08, left 09..0C, right 0D..10 (4 variants of each: that they
//         are speeds is a guess), 11 = none
//   byte2 3C / 3D, byte3 3E / 3F: something open / close, up / down (meaning not known; unused)
//   sound 15 + n, n = 0..31; the robot notifies "V<n>Play" and "V<n>End" as text
//   eyes  3B for 0, n + 47 (firmware Ver2.0) or n + 35 (Ver1.0) for n = 1..5; sent once, then 00
//
// Cyber Robot (name "Cyber Robot", AMICCOM MD7107; prof18/CyberRobotBrain, rogalmic/cyber-robot-web-if):
//   ASCII text: move "12D<d>S-1" (d: 0 forward, 1 backward, 2 left, 3 right), "12DE" (sent for
//   "stop moving", a guess), "99SP" stop, sound "56<n>E" (n = 1..10 seen), lights "78<n>" (n = 1..4)
//   How long one move command lasts is not known: it is repeated while driving.

import { t } from '../i18n/index.js';
import { fieldBrick } from './simulator.js';
import { BleTransport, subscribe, writeFast } from './ble.js';

export const FFF3 = 0xfff3;
export const FFF4 = 0xfff4;
export const FFF5 = 0xfff5;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');

/**
 * Wheel powers (−100..100) → a direction the robot knows: { dir: 'F'|'B'|'L'|'R'|null, power 0..100 }.
 * Both sides the same way: straight; else (or one side clearly slower): turn towards the slower side.
 */
export function tracksToDirection(left, right) {
  const l = clamp(left, -100, 100);
  const r = clamp(right, -100, 100);
  const top = Math.max(Math.abs(l), Math.abs(r));
  if (top < 5) return { dir: null, power: 0 };
  if (Math.sign(l) === Math.sign(r) && Math.abs(l - r) < top * 0.6) return { dir: l > 0 ? 'F' : 'B', power: Math.round((Math.abs(l) + Math.abs(r)) / 2) };
  return { dir: l > r ? 'R' : 'L', power: top };
}

/** A direction back to wheel powers (the simulator drives the field with these). */
export function directionToTracks(dir, power) {
  return { F: [power, power], B: [-power, -power], L: [-power, power], R: [power, -power] }[dir] ?? [0, 0];
}

// ---- Evolution Robot

export const EVO_PAUSE = [0x58, 0x11, 0x40, 0x40, 0x00, 0x00];
const EVO_BASE = { F: 0x01, B: 0x05, L: 0x09, R: 0x0d };
export const EVO_SOUNDS = 32;
export const EVO_EYES = 5;

/** Power 1..100 → variant 0..3 (the slowest first: a guess). */
const variant = (power) => clamp(Math.ceil(power / 25) - 1, 0, 3);

export function evoMessage({ dir = null, power = 0, sound = null, eyes = null, firmware = 2 } = {}) {
  const m = [...EVO_PAUSE];
  if (dir) m[1] = EVO_BASE[dir] + variant(power);
  if (sound != null) m[4] = 0x15 + clamp(sound, 0, EVO_SOUNDS - 1);
  if (eyes != null) m[5] = eyes === 0 ? 0x3b : clamp(eyes, 1, 63) + (firmware === 1 ? 0x35 : 0x47);
  return new Uint8Array(m);
}

/** A move byte → { dir, power } (power: the middle of the variant's band). */
export function evoMove(b) {
  for (const [dir, base] of Object.entries(EVO_BASE)) if (b >= base && b < base + 4) return { dir, power: (b - base + 1) * 25 };
  return { dir: null, power: 0 };
}

// ---- Cyber Robot

const CYBER_DIR = { F: 0, B: 1, L: 2, R: 3 };
export const CYBER_SOUNDS = 10;
export const CYBER_LIGHTS = 4;
export const cyberText = {
  move: (dir) => `12D${CYBER_DIR[dir]}S-1`,
  halt: () => '12DE',
  stop: () => '99SP',
  sound: (n) => `56${clamp(n, 1, CYBER_SOUNDS)}E`,
  light: (n) => `78${clamp(n, 1, CYBER_LIGHTS)}`,
};
const enc = new TextEncoder();
const dec = new TextDecoder();

// ---- Bluetooth

class ClementoniBle extends BleTransport {
  constructor() {
    super();
    this.onmessage = null;
  }

  requestOptions() {
    return { filters: [{ name: this.constructor.defaultName }, { namePrefix: this.constructor.namePrefix }], optionalServices: [FFF3, 'device_information'] };
  }

  async setup(server) {
    const s = await server.getPrimaryService(FFF3);
    this.out = await s.getCharacteristic(FFF5);
    try {
      await subscribe(await s.getCharacteristic(FFF4), (b) => this.onmessage?.(b));
    } catch {}
    // Evolution: eye codes differ between firmware Ver1.0 and Ver2.0
    try {
      const info = await server.getPrimaryService('device_information');
      this.firmware = dec.decode(await (await info.getCharacteristic('firmware_revision_string')).readValue());
    } catch {
      this.firmware = null;
    }
  }

  send(bytes) {
    return writeFast(this.out, bytes);
  }
}

export class EvoBleTransport extends ClementoniBle {
  static defaultName = 'Evolution-Robot';
  static namePrefix = 'Evolution';
}

export class CyberBleTransport extends ClementoniBle {
  static defaultName = 'Cyber Robot';
  static namePrefix = 'Cyber';
}

// ---- simulators: the robot on the shared field, wheels as the direction says

class ClementoniSim {
  constructor({ robot = 1 } = {}) {
    this.robot = robot; // which robot on the field (stores/fleet.js)
    this.onmessage = null;
    this.ondisconnect = null;
    this.firmware = 'Ver2.0';
    this.received = [];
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

  _drive(dir, power) {
    directionToTracks(dir, power).forEach((p, i) => {
      const m = this.brick.motors[i];
      m.power = p;
      m.run = p ? 0x20 : 0;
      m.mode = p ? 1 : 0;
    });
    clearTimeout(this._hold);
    // like a robot that gets no more commands: it stops after a while
    if (dir) this._hold = setTimeout(() => this._drive(null, 0), 600);
  }

  _sound(n) {
    this.brick.tones.push({ sound: n, t: performance.now() });
    if (this.brick.tones.length > 50) this.brick.tones.shift();
  }

  async close() {
    clearTimeout(this._hold);
    for (const m of this.brick?.motors ?? []) Object.assign(m, { power: 0, run: 0, mode: 0 });
    this.brick?.stop();
  }
}

export class EvoSimTransport extends ClementoniSim {
  get name() {
    return 'Evolution Robot (sim)';
  }

  async send(b) {
    if (b.length !== 6 || b[0] !== 0x58) throw new Error('bad message');
    this.received.push(toHex(b));
    if (this.received.length > 50) this.received.shift();
    const { dir, power } = evoMove(b[1]);
    this._drive(dir, power);
    if (b[4] >= 0x15) {
      const n = b[4] - 0x15;
      this._sound(n + 1);
      this.onmessage?.(enc.encode(`V${n}Play`));
    }
    if (b[5]) this.eyes = b[5];
  }
}

export class CyberSimTransport extends ClementoniSim {
  get name() {
    return 'Cyber Robot (sim)';
  }

  async send(b) {
    const s = dec.decode(b);
    this.received.push(s);
    if (this.received.length > 50) this.received.shift();
    let m;
    if ((m = /^12D([0-3])S-1$/.exec(s))) this._drive('FBLR'[m[1]], 70);
    else if (s === '12DE' || s === '99SP') this._drive(null, 0);
    else if ((m = /^56(\d+)E$/.exec(s))) this._sound(Number(m[1]));
    else if ((m = /^78([1-4])$/.exec(s))) this.light = Number(m[1]);
    else throw new Error('unknown command ' + s);
  }
}

// ---- clients (see the client contract in lib/bricks/registry.js)

class ClementoniRobot {
  constructor(transport) {
    this.t = transport;
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.traffic = [];
    this.power = [0, 0];
    this._chain = Promise.resolve();
    this._queued = 0;
    this._timer = null;
    transport.onmessage = (m) => this._log('rx', m);
    transport.ondisconnect = () => {
      clearInterval(this._timer);
      this.ondisconnect?.();
    };
  }

  _log(dir, bytes) {
    const hex = toHex(bytes);
    const text = /^[\x20-\x7e]+$/.test(dec.decode(bytes)) ? ` "${dec.decode(bytes)}"` : '';
    this.traffic.push({ dir, hex: hex + text, at: Date.now() });
    if (this.traffic.length > 200) this.traffic.splice(0, this.traffic.length - 200);
  }

  /** One write at a time; repeats are dropped when the link is busy. */
  _write(bytes, { droppable = false } = {}) {
    if (droppable && this._queued > 2) return Promise.resolve();
    this._queued++;
    const p = this._chain.then(() => {
      this._log('tx', bytes);
      return this.t.send(bytes);
    });
    this._chain = p.catch(() => {}).finally(() => this._queued--);
    return p;
  }

  get direction() {
    return tracksToDirection(this.power[0], this.power[1]);
  }

  async disconnect() {
    try {
      await this.stopAllMotors();
    } catch {}
    clearInterval(this._timer);
    await this.t.close();
  }

  /** Port 0 = left side, 1 = right side: together they say where to go. */
  setMotor(port, power) {
    if (port !== 0 && port !== 1) return Promise.resolve();
    this.power[port] = clamp(power, -100, 100);
    this._pending ??= Promise.resolve().then(() => {
      this._pending = null;
      return this._sendMove();
    });
    return this._pending;
  }

  async getDeviceInfo() {
    return { name: this.t.name, firmware: this.t.firmware ?? undefined };
  }
}

export class EvolutionRobot extends ClementoniRobot {
  constructor(transport) {
    super(transport);
    this.soundCount = EVO_SOUNDS;
    this.eyes = 0;
  }

  get firmware() {
    return /1\.0/.test(this.t.firmware ?? '') ? 1 : 2;
  }

  async connect() {
    await this.t.open();
    // the robot is fed the current message every 100 ms, as the app does
    this._timer = setInterval(() => this._sendMove(true).catch(() => {}), 100);
  }

  _sendMove(droppable = false) {
    return this._write(evoMessage({ ...this.direction, firmware: this.firmware }), { droppable });
  }

  async stopAllMotors() {
    this.power = [0, 0];
    await this._write(new Uint8Array(EVO_PAUSE));
    await sleep(20);
    await this._write(new Uint8Array(EVO_PAUSE));
  }

  /** n = 1..32 */
  playSound(n) {
    return this._write(evoMessage({ ...this.direction, sound: clamp(n, 1, EVO_SOUNDS) - 1, firmware: this.firmware }));
  }

  /** The next eye pattern (1..5, then off). */
  nextEyes() {
    this.eyes = (this.eyes + 1) % (EVO_EYES + 1);
    return this._write(evoMessage({ ...this.direction, eyes: this.eyes, firmware: this.firmware }));
  }
}

export class CyberRobot extends ClementoniRobot {
  constructor(transport) {
    super(transport);
    this.soundCount = CYBER_SOUNDS;
    this.light = 0;
  }

  async connect() {
    await this.t.open();
    // a move command is repeated while driving (how long one lasts is not known)
    this._timer = setInterval(() => this.direction.dir && this._sendMove(true).catch(() => {}), 200);
  }

  _text(s, opts) {
    return this._write(enc.encode(s), opts);
  }

  _sendMove(droppable = false) {
    const { dir } = this.direction;
    if (dir) return this._text(cyberText.move(dir), { droppable });
    return this._text(cyberText.halt());
  }

  async stopAllMotors() {
    this.power = [0, 0];
    await this._text(cyberText.halt());
    await this._text(cyberText.stop());
  }

  playSound(n) {
    return this._text(cyberText.sound(n));
  }

  /** The next light pattern 1..4. */
  nextLight() {
    this.light = (this.light % CYBER_LIGHTS) + 1;
    return this._text(cyberText.light(this.light));
  }
}
