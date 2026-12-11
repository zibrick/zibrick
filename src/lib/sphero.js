// Sphero robot balls over Bluetooth LE: Mini and BOLT (API v2), SPRK+ (API v1).
// Bytes as spherov2.py, spherov2.js and Orbotix's sphero.js send them (all MIT); not yet tried on a ball.
//
// API v2: service 00010001-574f-4f20-5370-6865726f2121, characteristic 00010002 (write + notify);
// first the ASCII "usetheforce...band" goes to 00020005 (service 00020001), then Wake.
//   packet: 8D FLAGS [TID] DID CID SEQ [ERR in replies] DATA… CHK D8
//   CHK = ~(sum of FLAGS…DATA) & 0xFF; AB, 8D, D8 inside are sent as AB + (byte & ~0x88)
//   BOLT has two processors: TID 0x11 (power, LEDs) and 0x12 (driving, matrix)
// API v1 (SPRK+): service 22bb746f-2bb0-… gets "011i3" (anti-DoS 2bbd), 0x07 (TX power 2bb2) and
// 0x01 (wake 2bbf); commands go to 2ba1 and replies come on 2ba6 (service 22bb746f-2ba0-…).
//   packet: FF FF DID CID SEQ DLEN DATA… CHK, DLEN = data + 1, CHK = ~(sum of DID…DATA) & 0xFF
//   reply:  FF FF MRSP SEQ DLEN DATA… CHK
//
// The ball is driven like a two-wheel robot: raw motor power for the left and right wheels
// (v2 16/01, v1 02/33: [left mode, left speed, right mode, right speed], mode 1 forward, 2 back).
import { t } from '../i18n/index.js';
import { fieldBrick } from './simulator.js';
import { playBrowserTone, stopBrowserTone } from './webaudio.js';
import { BleTransport, subscribe, writeAck } from './ble.js';

const v2uuid = (n) => `000${n}-574f-4f20-5370-6865726f2121`;
const v1uuid = (n) => `22bb746f-${n}-7554-2d6f-726568705327`;
export const SPHERO_V2 = { service: v2uuid('10001'), api: v2uuid('10002'), dfu: v2uuid('20001'), antiDos: v2uuid('20005') };
export const SPHERO_V1 = { ble: v1uuid('2bb0'), robot: v1uuid('2ba0'), antiDos: v1uuid('2bbd'), txPower: v1uuid('2bb2'), wake: v1uuid('2bbf'), commands: v1uuid('2ba1'), replies: v1uuid('2ba6') };

const SOP = 0x8d;
const EOP = 0xd8;
const ESC = 0xab;
const FLAG = { REPLY: 0x01, WANT_REPLY: 0x02, ACTIVITY: 0x08, TID: 0x10, SID: 0x20 };

const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
const checksum = (bytes) => ~bytes.reduce((s, b) => s + b, 0) & 0xff;

/** One API v2 packet. */
export function encodeV2({ did, cid, seq, data = [], tid = null, reply = false }) {
  const flags = FLAG.WANT_REPLY | FLAG.ACTIVITY | (tid != null ? FLAG.TID : 0) | (reply ? FLAG.REPLY : 0);
  const body = [flags, ...(tid != null ? [tid] : []), did, cid, seq, ...data];
  const out = [SOP];
  for (const b of [...body, checksum(body)]) {
    if (b === SOP || b === EOP || b === ESC) out.push(ESC, b & ~0x88);
    else out.push(b);
  }
  out.push(EOP);
  return Uint8Array.from(out);
}

/** Collects API v2 bytes (packets may be split over notifications) → packets. */
export class V2Reader {
  constructor(onpacket) {
    this.onpacket = onpacket;
    this.buf = null;
    this.esc = false;
  }

  push(bytes) {
    for (const b of bytes) {
      if (b === SOP) (this.buf = []), (this.esc = false);
      else if (!this.buf) continue;
      else if (b === EOP) {
        const p = this.buf;
        this.buf = null;
        this._packet(p);
      } else if (b === ESC) this.esc = true;
      else {
        this.buf.push(this.esc ? b | 0x88 : b);
        this.esc = false;
        if (this.buf.length > 512) this.buf = null; // garbage
      }
    }
  }

  _packet(p) {
    if (p.length < 5 || checksum(p.slice(0, -1)) !== p[p.length - 1]) return;
    const flags = p[0];
    let i = 1;
    if (flags & FLAG.TID) i++;
    if (flags & FLAG.SID) i++;
    const [did, cid, seq] = p.slice(i, i + 3);
    i += 3;
    const reply = !!(flags & FLAG.REPLY);
    const err = reply ? p[i++] : 0;
    this.onpacket({ did, cid, seq, reply, err, data: p.slice(i, -1) });
  }
}

/** One API v1 command. */
export function encodeV1({ did, cid, seq, data = [] }) {
  const body = [did, cid, seq, data.length + 1, ...data];
  return Uint8Array.from([0xff, 0xff, ...body, checksum(body)]);
}

/** Collects API v1 replies (FF FF MRSP SEQ DLEN DATA CHK; async FF FE …) → { seq, err, data }. */
export class V1Reader {
  constructor(onpacket) {
    this.onpacket = onpacket;
    this.buf = [];
  }

  push(bytes) {
    this.buf.push(...bytes);
    for (;;) {
      const start = this.buf.findIndex((b, i) => b === 0xff && (this.buf[i + 1] === 0xff || this.buf[i + 1] === 0xfe));
      if (start < 0) return void (this.buf = []);
      if (start) this.buf.splice(0, start);
      if (this.buf.length < 5) return;
      const async = this.buf[1] === 0xfe;
      const len = async ? (this.buf[3] << 8) | this.buf[4] : this.buf[4];
      const total = 5 + len; // FF FF/FE + 3 header bytes, then DLEN bytes (data and checksum)
      if (this.buf.length < total) return;
      const p = this.buf.splice(0, total);
      if (async || checksum(p.slice(2, -1)) !== p[p.length - 1]) continue;
      this.onpacket({ err: p[2], seq: p[3], data: p.slice(5, -1) });
    }
  }
}

// commands: [device id, command id]
const V2 = { WAKE: [0x13, 0x0d], SLEEP: [0x13, 0x01], VOLTAGE: [0x13, 0x03], RAW_MOTORS: [0x16, 0x01], MINI_LEDS: [0x1a, 0x0e], BOLT_LEDS: [0x1a, 0x1c], MATRIX_COLOR: [0x1a, 0x2f] };
const V1 = { RAW_MOTORS: [0x02, 0x33], RGB: [0x02, 0x20], POWER_STATE: [0x00, 0x20], SLEEP: [0x00, 0x22] };

/** −100..100 → [mode, speed]: mode 0 off, 1 forward, 2 back; speed 0..255. */
export function rawMotor(p) {
  p = Math.max(-100, Math.min(100, Math.round(Number(p) || 0)));
  return p === 0 ? [0, 0] : [p > 0 ? 1 : 2, Math.round((Math.abs(p) * 255) / 100)];
}

/** Battery volts → % (a LiPo cell: 3.5 V empty, 4.1 V full). */
export const batteryPctOf = (volts) => Math.max(0, Math.min(100, Math.round(((volts - 3.5) / 0.6) * 100)));

/** Web Bluetooth link to a ball: `api` 'v2' or 'v1', names starting with `prefix`. */
export class SpheroBleTransport extends BleTransport {
  static prefix = 'SM-';
  static api = 'v2';
  static defaultName = 'Sphero';

  constructor() {
    super();
    this.onbytes = null;
    this.api = this.constructor.api;
  }

  requestOptions() {
    const v2 = this.api === 'v2';
    return { filters: [{ namePrefix: this.constructor.prefix }], optionalServices: v2 ? [SPHERO_V2.service, SPHERO_V2.dfu] : [SPHERO_V1.ble, SPHERO_V1.robot] };
  }

  async setup(server) {
    if (this.api === 'v2') {
      const dfu = await server.getPrimaryService(SPHERO_V2.dfu);
      await (await dfu.getCharacteristic(SPHERO_V2.antiDos)).writeValue(new TextEncoder().encode('usetheforce...band'));
      const api = await server.getPrimaryService(SPHERO_V2.service);
      this.tx = this.rx = await api.getCharacteristic(SPHERO_V2.api);
    } else {
      const ble = await server.getPrimaryService(SPHERO_V1.ble);
      await (await ble.getCharacteristic(SPHERO_V1.antiDos)).writeValue(new TextEncoder().encode('011i3'));
      await (await ble.getCharacteristic(SPHERO_V1.txPower)).writeValue(Uint8Array.of(0x07));
      await (await ble.getCharacteristic(SPHERO_V1.wake)).writeValue(Uint8Array.of(0x01));
      const robot = await server.getPrimaryService(SPHERO_V1.robot);
      this.tx = await robot.getCharacteristic(SPHERO_V1.commands);
      this.rx = await robot.getCharacteristic(SPHERO_V1.replies);
    }
    await subscribe(this.rx, (b) => this.onbytes?.(b));
  }

  send(bytes) {
    return writeAck(this.tx, bytes);
  }
}
export class SpheroMiniBle extends SpheroBleTransport {
  static prefix = 'SM-';
}
export class SpheroBoltBle extends SpheroBleTransport {
  static prefix = 'SB-';
}
export class SpheroSprkBle extends SpheroBleTransport {
  static prefix = 'SK-';
  static api = 'v1';
}

/**
 * A Sphero ball (client contract: lib/bricks/registry.js). Motor ports 0, 1 = left, right wheel.
 * `kind`: 'mini' | 'bolt' | 'sprk'.
 */
export class Sphero {
  constructor(transport, { kind = 'mini' } = {}) {
    this.t = transport;
    this.kind = kind;
    this.api = kind === 'sprk' ? 'v1' : 'v2';
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.traffic = [];
    this.power = [0, 0];
    this._seq = 0;
    this._pending = new Map(); // seq → resolve
    this._chain = Promise.resolve();
    const onpacket = (p) => this._reply(p);
    this.reader = this.api === 'v2' ? new V2Reader(onpacket) : new V1Reader(onpacket);
    transport.onbytes = (b) => {
      this._log('rx', b);
      this.reader.push(b);
    };
    transport.ondisconnect = () => this.ondisconnect?.();
  }

  _log(dir, bytes) {
    this.traffic.push({ dir, hex: toHex(bytes), at: Date.now() });
    if (this.traffic.length > 200) this.traffic.splice(0, this.traffic.length - 200);
  }

  _reply(p) {
    if (this.api === 'v2' && !p.reply) return; // something the ball sends by itself
    const done = this._pending.get(p.seq);
    if (done) done(p);
  }

  /** Send a command; resolves with the reply ({ err, data }) or null after `ms`. */
  _cmd([did, cid], data = [], { tid = null, ms = 600 } = {}) {
    const seq = (this._seq = (this._seq + 1) & 0xff);
    const bytes = this.api === 'v2' ? encodeV2({ did, cid, seq, data, tid }) : encodeV1({ did, cid, seq, data });
    const reply = new Promise((resolve) => {
      const timer = setTimeout(() => (this._pending.delete(seq), resolve(null)), ms);
      this._pending.set(seq, (p) => (clearTimeout(timer), this._pending.delete(seq), resolve(p)));
    });
    const sent = this._chain.then(() => {
      this._log('tx', bytes);
      return this.t.send(bytes);
    });
    this._chain = sent.catch(() => {});
    return sent.then(() => reply);
  }

  // BOLT: power and LEDs go to the first processor, driving and the matrix to the second
  get _drive() {
    return this.kind === 'bolt' ? { tid: 0x12 } : {};
  }

  get _power() {
    return this.kind === 'bolt' ? { tid: 0x11 } : {};
  }

  async connect() {
    await this.t.open();
    if (this.api === 'v2') await this._cmd(V2.WAKE, [], this._power);
    await this.setColor(0, 255, 0);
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

  // ---- motors: the two wheels inside the ball
  async setMotor(port, power) {
    if (port !== 0 && port !== 1) return;
    this.power[port] = Math.round(Number(power) || 0);
    const data = [...rawMotor(this.power[0]), ...rawMotor(this.power[1])];
    await this._cmd(this.api === 'v2' ? V2.RAW_MOTORS : V1.RAW_MOTORS, data, { ...this._drive, ms: 300 });
  }

  async stopAllMotors() {
    this.power = [0, 0];
    await this._cmd(this.api === 'v2' ? V2.RAW_MOTORS : V1.RAW_MOTORS, [0, 0, 0, 0], { ...this._drive, ms: 300 });
  }

  // ---- lights
  async setColor(r, g, b) {
    if (this.kind === 'sprk') return this._cmd(V1.RGB, [r, g, b, 0]);
    if (this.kind === 'bolt') {
      await this._cmd(V2.BOLT_LEDS, [0x3f, r, g, b, r, g, b], this._power);
      return this._cmd(V2.MATRIX_COLOR, [r, g, b], this._drive);
    }
    return this._cmd(V2.MINI_LEDS, [0x00, 0x0e, r, g, b]); // body red, green, blue
  }

  // ---- battery
  async getBatteryPct() {
    if (this.api === 'v1') {
      const p = await this._cmd(V1.POWER_STATE);
      return p && p.data.length >= 4 ? batteryPctOf(((p.data[2] << 8) | p.data[3]) / 100) : null;
    }
    const p = await this._cmd(V2.VOLTAGE, [], this._power);
    return p && !p.err && p.data.length >= 2 ? batteryPctOf(((p.data[0] << 8) | p.data[1]) / 100) : null;
  }

  // ---- sound: the browser plays it (the balls have no speaker)
  playTone(hz, ms) {
    return playBrowserTone(hz, ms);
  }

  stopSound() {
    stopBrowserTone();
  }
}

// ---------------------------------------------------------------- simulator

/** A simulated ball on the shared field: it answers commands and turns its two wheels. */
export class SpheroSimTransport {
  static api = 'v2';

  constructor({ robot = 1 } = {}) {
    this.robot = robot; // which robot on the field (stores/fleet.js)
    this.onbytes = null;
    this.ondisconnect = null;
    this.api = this.constructor.api;
    this.name = 'Sphero (sim)';
    this.color = null;
    const onpacket = (p) => this._command(p);
    this.reader = this.api === 'v2' ? new V2Reader(onpacket) : null;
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
  }

  async send(bytes) {
    if (this.api === 'v2') return this.reader.push(bytes);
    // v1: FF FF DID CID SEQ DLEN DATA CHK
    const [, , did, cid, seq, len] = bytes;
    this._command({ did, cid, seq, data: [...bytes.slice(6, 5 + len)] });
  }

  _command({ did, cid, seq, data }) {
    let reply = [];
    const motors = (did === 0x16 && cid === 0x01) || (did === 0x02 && cid === 0x33);
    if (motors) {
      const power = (mode, speed) => (mode === 1 ? 1 : mode === 2 ? -1 : 0) * Math.round((speed * 100) / 255);
      [power(data[0], data[1]), power(data[2], data[3])].forEach((p, i) => Object.assign(this.world.motors[i], { power: p, run: p ? 0x20 : 0, limit: 0, tacho: 0 }));
    } else if (did === 0x13 && cid === 0x03) reply = [0x01, 0x90]; // 4.00 V
    else if (did === 0x00 && cid === 0x20) reply = [1, 2, 0x01, 0x90, 0, 0, 0, 0];
    else if ((did === 0x1a && cid === 0x0e) || (did === 0x02 && cid === 0x20)) this.color = data;
    let out;
    if (this.api === 'v2') out = encodeV2({ did, cid, seq, data: [0, ...reply], reply: true });
    else {
      const body = [0x00, seq, reply.length + 1, ...reply]; // MRSP 0 = OK
      out = Uint8Array.from([0xff, 0xff, ...body, checksum(body)]);
    }
    setTimeout(() => this.onbytes?.(out), 3);
  }

  async close() {
    for (const m of this.world?.motors ?? []) Object.assign(m, { power: 0, run: 0, limit: 0 });
    this.world?.stop();
  }
}
export class SpheroV1SimTransport extends SpheroSimTransport {
  static api = 'v1';
}
