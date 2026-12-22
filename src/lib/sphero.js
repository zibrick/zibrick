// Sphero robot balls: Mini and BOLT (Bluetooth LE, API v2), SPRK+ (Bluetooth LE, API v1),
// Sphero 2.0 and SPRK (classic Bluetooth, the Serial Port Profile: API v1 straight over Web Serial),
// the Star Wars droids: BB-8 (API v1, like SPRK+), BB-9E, R2-D2 and R2-Q5 (API v2 without processor ids,
// lights through a 16-bit LED mask, animations of their own; spherov2 asks for 120 ms between commands),
// Ollie (API v1, like SPRK+ and BB-8: spherov2 builds BB-8 on its Ollie), RVR / RVR+ (API v2 with source
// and target ids: TID 0x11 Nordic for power, LEDs, the color sensor; 0x12 ST for driving; SID 0x01 —
// facts from spherov2 and from Sphero's RVR SDK documents, whose code is not open: tools/research/sphero-ollie-rvr.md).
// RVR is a tracked robot, not a ball: it drives with "tank normalized" (16/33 [left, right int8]), which the
// robot drops after 2 s without a new one (its control timeout), so it goes again every 0.5 s while moving.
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
// Sphero 2.0 / SPRK: the same v1 packets as raw bytes over RFCOMM, no anti-DoS or wake writes
// (Orbotix's sphero.js opens the serial port and sends them as they are).
//
// Driving keeps the ball's stabilization on: Roll (v1 02/30 [speed, heading hi, lo, go], SPRK+ adds a
// reverse flag) and Drive with heading (v2 16/07 [speed, heading hi, lo, flags]), as Sphero Edu does.
// Raw motor power (v1 02/33, v2 16/01) would switch stabilization off (Sphero API 1.20): the cart inside
// tips over and the ball wobbles or jumps. Left and right wheel power from the app become speed
// (their mean) and a heading that turns while they differ (TURN_RATE); 0 is where the ball faced
// on connecting, 90 is to its right.
// Battery: Sphero 2.0 has two cells (7.0 V low, 6.5 V critical by the API), the BLE balls one.
import { t } from '../i18n/index.js';
import { fieldBrick } from './simulator.js';
import { playBrowserTone, stopBrowserTone } from './webaudio.js';
import { BleTransport, subscribe, writeAck } from './ble.js';
import { SerialTransport, serialRequestOptions } from './transport.js';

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
export function encodeV2({ did, cid, seq, data = [], tid = null, sid = null, reply = false }) {
  const flags = FLAG.WANT_REPLY | FLAG.ACTIVITY | (tid != null ? FLAG.TID : 0) | (sid != null ? FLAG.SID : 0) | (reply ? FLAG.REPLY : 0);
  const body = [flags, ...(tid != null ? [tid] : []), ...(sid != null ? [sid] : []), did, cid, seq, ...data];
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
const V2 = { BATTERY_PCT: [0x13, 0x10], TANK: [0x16, 0x33], LEDS32: [0x1a, 0x1a], ANIMATION: [0x17, 0x05], LEG_ACTION: [0x17, 0x0d], LEDS16: [0x1a, 0x0e], WAKE: [0x13, 0x0d], VOLTAGE: [0x13, 0x03], ROLL: [0x16, 0x07], RESET_YAW: [0x16, 0x06], STABILIZE: [0x16, 0x0c], MINI_LEDS: [0x1a, 0x0e], BOLT_LEDS: [0x1a, 0x1c], MATRIX_COLOR: [0x1a, 0x2f] };
const V1 = { ROLL: [0x02, 0x30], HEADING: [0x02, 0x01], STABILIZE: [0x02, 0x02], BACK_LED: [0x02, 0x21], RGB: [0x02, 0x20], POWER_STATE: [0x00, 0x20] };

/** Kinds that speak API v1. */
export const V1_KINDS = ['sprk', 'classic', 'bb8', 'ollie'];
/** Droids (spherov2 toy LEDs): which bits of the 16-bit LED mask make the main color, values in bit order. */
export const DROID_LEDS = {
  bb9e: { color: 0x0007, rgb: (r, g, b) => [r, g, b], on: [[0x0010, [255]]] }, // body red, green, blue; the head light on
  r2d2: { color: 0x0077, rgb: (r, g, b) => [r, g, b, r, g, b], on: [[0x0088, [255, 255]]] }, // front and back; logic displays, holo projector
};
DROID_LEDS.r2q5 = DROID_LEDS.r2d2;
/** Animations the Action button plays, by droid (spherov2 enums: yes, excited, laugh, happy…). */
export const DROID_ANIMATIONS = { bb9e: [4, 9, 11, 26, 28], r2d2: [21, 12, 15, 40, 22], r2q5: [21, 12, 15, 40, 22] };

/** Degrees a second the heading turns with one wheel full forward and the other full back. */
export const TURN_RATE = 180;

/**
 * The drive command for a ball: speed −100..100 (backward = heading + 180 and, where the firmware
 * has it, the reverse flag, as spherov2 does), heading in degrees; `stop` brakes instead of
 * holding the heading. → [[did, cid], data]
 */
export function rollCommand(kind, speed, heading, stop = false) {
  const back = speed < 0 && !stop;
  const h = (((Math.round(heading) + (back ? 180 : 0)) % 360) + 360) % 360;
  const s = stop ? 0 : Math.round((Math.min(100, Math.abs(Number(speed) || 0)) * 255) / 100);
  if (kind === 'classic') return [V1.ROLL, [s, h >> 8, h & 0xff, stop ? 0 : 1]];
  if (V1_KINDS.includes(kind)) return [V1.ROLL, [s, h >> 8, h & 0xff, stop ? 0 : 1, back ? 1 : 0]];
  return [V2.ROLL, [s, h >> 8, h & 0xff, back ? 1 : 0]];
}

/** Battery volts → % (LiPo: 3.5 V empty, 4.1 V full per cell). */
export const batteryPctOf = (volts, cells = 1) => Math.max(0, Math.min(100, Math.round(((volts / cells - 3.5) / 0.6) * 100)));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
export class SpheroBb8Ble extends SpheroBleTransport {
  static prefix = 'BB-';
  static api = 'v1';
  static defaultName = 'BB-8';
}
export class SpheroBb9eBle extends SpheroBleTransport {
  static prefix = 'GB-';
  static defaultName = 'BB-9E';
}
export class SpheroR2d2Ble extends SpheroBleTransport {
  static prefix = 'D2-';
  static defaultName = 'R2-D2';
}
export class SpheroR2q5Ble extends SpheroBleTransport {
  static prefix = 'Q5-';
  static defaultName = 'R2-Q5';
}
export class SpheroOllieBle extends SpheroBleTransport {
  static prefix = '2B-';
  static api = 'v1';
  static defaultName = 'Ollie';
}
export class SpheroRvrBle extends SpheroBleTransport {
  static prefix = 'RV-';
  static defaultName = 'RVR';

  async setup(server) {
    // spherov2 doesn't unlock RVR with "usetheforce…band": try it where the service exists, as the balls want it
    try {
      const dfu = await server.getPrimaryService(SPHERO_V2.dfu);
      await (await dfu.getCharacteristic(SPHERO_V2.antiDos)).writeValue(new TextEncoder().encode('usetheforce...band'));
    } catch {}
    const api = await server.getPrimaryService(SPHERO_V2.service);
    this.tx = this.rx = await api.getCharacteristic(SPHERO_V2.api);
    await subscribe(this.rx, (b) => this.onbytes?.(b));
  }
}

/** Web Serial: a paired Sphero 2.0 / SPRK over classic Bluetooth, raw API v1 bytes. */
export class SpheroSerialTransport extends SerialTransport {
  static api = 'v1';

  constructor() {
    super();
    this.onbytes = null;
    this.api = 'v1';
  }

  get label() {
    return 'Bluetooth (Web Serial)';
  }

  get name() {
    return 'Sphero';
  }

  async open() {
    this.port = await navigator.serial.requestPort(serialRequestOptions());
    await this.port.open({ baudRate: 115200 }); // ignored over RFCOMM, required by the API
    this.writer = this.port.writable.getWriter();
    this._readLoop();
  }

  send(bytes) {
    return this.writer.write(bytes);
  }

  _feed(chunk) {
    try {
      this.onbytes?.(chunk);
    } catch (e) {
      console.warn('bad reply', e);
    }
  }
}

/**
 * A Sphero ball (client contract: lib/bricks/registry.js). Motor ports 0, 1 = left, right wheel.
 * `kind`: 'mini' | 'bolt' | 'sprk' (BLE, API v1) | 'classic' (Sphero 2.0 / SPRK, serial, API v1) |
 * 'bb8' | 'ollie' (BLE, API v1) | 'bb9e' | 'r2d2' | 'r2q5' (droids, BLE, API v2) | 'rvr' (tracks, API v2 with ids).
 */
export class Sphero {
  constructor(transport, { kind = 'mini' } = {}) {
    this.t = transport;
    this.kind = kind;
    this.api = V1_KINDS.includes(kind) ? 'v1' : 'v2';
    this.droid = DROID_LEDS[kind] ?? null; // BB-9E, R2-D2, R2-Q5
    this.rvr = kind === 'rvr';
    this._gap = this.droid ? (transport.cmdGap ?? 120) : this.rvr ? (transport.cmdGap ?? 75) : 0; // ms between commands (the simulator needs none)
    this._anim = 0;
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.traffic = [];
    this.power = [0, 0];
    this.heading = 0; // where the ball heads, degrees from where it faced on connecting
    this._tick = null; // resends the drive command while moving, turning the heading
    this._turnAt = null;
    this._rate = 0; // degrees a second
    this._steering = null;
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
  _cmd([did, cid], data = [], { tid = null, sid = null, ms = 600 } = {}) {
    const seq = (this._seq = (this._seq + 1) & 0xff);
    const bytes = this.api === 'v2' ? encodeV2({ did, cid, seq, data, tid, sid }) : encodeV1({ did, cid, seq, data });
    const reply = new Promise((resolve) => {
      const timer = setTimeout(() => (this._pending.delete(seq), resolve(null)), ms);
      this._pending.set(seq, (p) => (clearTimeout(timer), this._pending.delete(seq), resolve(p)));
    });
    const sent = this._chain.then(() => {
      this._log('tx', bytes);
      return this.t.send(bytes);
    });
    this._chain = sent.then(() => this._gap && sleep(this._gap)).catch(() => {});
    return sent.then(() => reply);
  }

  // BOLT: power and LEDs go to the first processor, driving and the matrix to the second
  // RVR: the same two processors, and the packets also say who sends them
  get _drive() {
    return this.rvr ? { tid: 0x12, sid: 0x01 } : this.kind === 'bolt' ? { tid: 0x12 } : {};
  }

  get _power() {
    return this.rvr ? { tid: 0x11, sid: 0x01 } : this.kind === 'bolt' ? { tid: 0x11 } : {};
  }

  async connect() {
    await this.t.open();
    // stabilization on (a raw motor command from another app leaves it off), heading 0 = now
    if (this.rvr) {
      await this._cmd(V2.WAKE, [], this._power);
      await sleep(this._gap ? 1000 : 0); // Sphero's examples wait after waking it
      await this._cmd(V2.RESET_YAW, [], this._drive);
    } else if (this.api === 'v2') {
      await this._cmd(V2.WAKE, [], this._power);
      await this._cmd(V2.STABILIZE, [1], this._drive);
      await this._cmd(V2.RESET_YAW, [], this._drive);
      if (this.kind === 'r2d2' || this.kind === 'r2q5') await this._cmd(V2.LEG_ACTION, [1]); // three legs: it rolls only so
      for (const [mask, values] of this.droid?.on ?? []) await this._cmd(V2.LEDS16, [mask >> 8, mask & 0xff, ...values]);
    } else {
      await this._cmd(V1.STABILIZE, [1]);
      await this._cmd(V1.HEADING, [0, 0]);
      await this._cmd(V1.BACK_LED, [255]); // the tail light shows where "back" is
    }
    this.heading = 0;
    await this.setColor(0, 255, 0);
  }

  async disconnect() {
    try {
      await this.stopAllMotors();
    } catch {}
    this._stopTick();
    await this.t.close();
  }

  async getDeviceInfo() {
    return { name: this.t.name };
  }

  // ---- motors: the two wheels inside the ball, driven through speed and heading
  async setMotor(port, power) {
    if (port !== 0 && port !== 1) return;
    this.power[port] = Math.max(-100, Math.min(100, Math.round(Number(power) || 0)));
    await this._steer();
  }

  async stopAllMotors() {
    this.power = [0, 0];
    await this._steer();
  }

  /** Turns on the spot by `deg` (positive = right) and waits: exact, the ball holds the heading itself. */
  async turnBy(deg) {
    this.power = [0, 0];
    this._stopTick();
    if (this.rvr) return this._rvrTurn(Number(deg) || 0);
    this.heading = (((this.heading + (Number(deg) || 0)) % 360) + 360) % 360;
    await this._cmd(...rollCommand(this.kind, 0, this.heading), { ...this._drive, ms: 300 });
    await sleep(300 + Math.abs(deg) * 3);
  }

  // both wheels usually change at once (drive.setTracks): one command for the two
  _steer() {
    this._steering ??= Promise.resolve().then(() => {
      this._steering = null;
      return this._steerNow();
    });
    return this._steering;
  }

  /** RVR: from where it faces now, by steps it turns the short way (its heading is from the last yaw reset). */
  async _rvrTurn(deg) {
    let left = deg;
    while (Math.abs(left) > 0.5) {
      const step = Math.max(-150, Math.min(150, left));
      left -= step;
      await this._cmd(V2.RESET_YAW, [], this._drive);
      await this._cmd(...rollCommand(this.kind, 0, step), { ...this._drive, ms: 300 });
      await sleep(250 + Math.abs(step) * 5);
    }
  }

  _tank() {
    const v = this.power.map((p) => Math.round((p * 127) / 100) & 0xff);
    return this._cmd(V2.TANK, v, { ...this._drive, ms: 300 });
  }

  _steerNow() {
    if (this.rvr) {
      const moving = this.power[0] || this.power[1];
      if (!moving) this._stopTick();
      else this._tick ??= setInterval(() => this._tank().catch(() => {}), 500); // before its 2 s control timeout
      return this._tank();
    }
    if (!this.power[0] && !this.power[1]) {
      this._stopTick();
      return this._roll(true);
    }
    if (!this._tick) {
      this._turnAt = performance.now();
      this._tick = setInterval(() => this._roll().catch(() => {}), 100); // also before the motion timeout (2 s)
    }
    return this._roll();
  }

  _roll(stop = false) {
    const [l, r] = this.power;
    const now = performance.now();
    // the heading turned at the rate of the previous powers since the last command
    if (this._turnAt != null) this.heading = (((this.heading + (this._rate * (now - this._turnAt)) / 1000) % 360) + 360) % 360;
    this._rate = ((l - r) / 200) * TURN_RATE;
    this._turnAt = stop ? null : now;
    return this._cmd(...rollCommand(this.kind, (l + r) / 2, this.heading, stop), { ...this._drive, ms: 300 });
  }

  _stopTick() {
    clearInterval(this._tick);
    this._tick = null;
  }

  // ---- lights
  async setColor(r, g, b) {
    if (this.api === 'v1') return this._cmd(V1.RGB, [r, g, b, 0]);
    // RVR: headlights, status lights and the battery door lights (bits 0–17), as Sphero Edu's main light
    if (this.rvr) return this._cmd(V2.LEDS32, [0x00, 0x03, 0xff, 0xff, ...Array(6).fill([r, g, b]).flat()], this._power);
    if (this.droid) {
      const { color, rgb } = this.droid;
      return this._cmd(V2.LEDS16, [color >> 8, color & 0xff, ...rgb(r, g, b)]);
    }
    if (this.kind === 'bolt') {
      await this._cmd(V2.BOLT_LEDS, [0x3f, r, g, b, r, g, b], this._power);
      return this._cmd(V2.MATRIX_COLOR, [r, g, b], this._drive);
    }
    return this._cmd(V2.MINI_LEDS, [0x00, 0x0e, r, g, b]); // body red, green, blue
  }

  // ---- droids: the next of their animations (movement, lights and sound together)
  async playAnimation() {
    const list = DROID_ANIMATIONS[this.kind];
    if (!list) return;
    const n = list[this._anim++ % list.length];
    return this._cmd(V2.ANIMATION, [n >> 8, n & 0xff]);
  }

  // ---- battery
  async getBatteryPct() {
    if (this.api === 'v1') {
      const p = await this._cmd(V1.POWER_STATE);
      return p && p.data.length >= 4 ? batteryPctOf(((p.data[2] << 8) | p.data[3]) / 100, this.kind === 'classic' ? 2 : 1) : null;
    }
    if (this.rvr) {
      const q = await this._cmd(V2.BATTERY_PCT, [], this._power);
      return q && !q.err && q.data.length >= 1 ? q.data[0] : null;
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

/**
 * A simulated ball on the shared field: it answers commands and, like the real one, rolls toward
 * the heading it was given, turning its two wheels.
 */
export class SpheroSimTransport {
  static api = 'v2';
  static volts = 400; // reply to the battery query, 1/100 V

  constructor({ robot = 1 } = {}) {
    this.robot = robot; // which robot on the field (stores/fleet.js)
    this.onbytes = null;
    this.ondisconnect = null;
    this.api = this.constructor.api;
    this.name = 'Sphero (sim)';
    this.cmdGap = 0;
    this.commands = []; // [did, cid, data] for tests
    this.color = null;
    this.target = null; // { speed −100..100, heading in degrees }, null = braking
    this.tank = null; // RVR: [left, right] −100..100 straight to the tracks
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
    this._zero = this.world.robot.heading;
    this._timer = setInterval(() => this._follow(), 30);
  }

  async send(bytes) {
    if (this.api === 'v2') return this.reader.push(bytes);
    // v1: FF FF DID CID SEQ DLEN DATA CHK
    const [, , did, cid, seq, len] = bytes;
    this._command({ did, cid, seq, data: [...bytes.slice(6, 5 + len)] });
  }

  _command({ did, cid, seq, data }) {
    let reply = [];
    this.commands.push([did, cid, [...data]]);
    if (this.commands.length > 50) this.commands.shift();
    const roll = (did === 0x16 && cid === 0x07) || (did === 0x02 && cid === 0x30);
    if (roll) {
      const v1 = did === 0x02;
      const brake = v1 && data[3] === 0;
      const back = v1 ? !!data[4] : !!(data[3] & 1); // heading + 180 with the reverse flag: backward, facing the same way
      const heading = ((data[1] << 8) | data[2]) + (back ? 180 : 0);
      this.target = brake ? null : { speed: (back ? -1 : 1) * Math.round((data[0] * 100) / 255), heading }; // heading = where it faces
      this.tank = null;
      this._follow();
    } else if (did === 0x16 && cid === 0x33) {
      this.tank = [(data[0] << 24) >> 24, (data[1] << 24) >> 24].map((v) => Math.round((v * 100) / 127));
      this.target = null;
      this._follow();
    } else if ((did === 0x16 && cid === 0x06) || (did === 0x02 && cid === 0x01)) this._zero = this.world.robot.heading;
    else if (did === 0x13 && cid === 0x10) reply = [87];
    else if (did === 0x1a && cid === 0x1a) this.color = data.slice(4, 7);
    else if (did === 0x13 && cid === 0x03) reply = [this.constructor.volts >> 8, this.constructor.volts & 0xff];
    else if (did === 0x00 && cid === 0x20) reply = [1, 2, this.constructor.volts >> 8, this.constructor.volts & 0xff, 0, 0, 0, 0];
    else if ((did === 0x1a && cid === 0x0e) || (did === 0x02 && cid === 0x20)) this.color = data;
    let out;
    if (this.api === 'v2') out = encodeV2({ did, cid, seq, data: [0, ...reply], reply: true });
    else {
      const body = [0x00, seq, reply.length + 1, ...reply]; // MRSP 0 = OK
      out = Uint8Array.from([0xff, 0xff, ...body, checksum(body)]);
    }
    setTimeout(() => this.onbytes?.(out), 3);
  }

  /** The ball's control loop: turn toward the heading, roll when facing it (field heading: radians, clockwise). */
  _follow() {
    if (!this.world) return;
    let left = 0;
    let right = 0;
    if (this.tank) [left, right] = this.tank;
    else if (this.target) {
      const facing = (((this.world.robot.heading - this._zero) * 180) / Math.PI) % 360;
      const off = ((((this.target.heading - facing) % 360) + 540) % 360) - 180;
      const turn = Math.max(-60, Math.min(60, off * 2));
      const roll = this.target.speed * Math.max(0, Math.cos((off * Math.PI) / 180));
      [left, right] = [roll + turn, roll - turn].map((p) => Math.round(Math.max(-100, Math.min(100, p))));
    }
    [left, right].forEach((p, i) => Object.assign(this.world.motors[i], { power: p, run: p ? 0x20 : 0, limit: 0, tacho: 0 }));
  }

  async close() {
    clearInterval(this._timer);
    this.target = null;
    for (const m of this.world?.motors ?? []) Object.assign(m, { power: 0, run: 0, limit: 0 });
    this.world?.stop();
  }
}
export class SpheroV1SimTransport extends SpheroSimTransport {
  static api = 'v1';
}
export class SpheroClassicSimTransport extends SpheroV1SimTransport {
  static volts = 790; // two cells
}
