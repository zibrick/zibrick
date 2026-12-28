// LEGO MINDSTORMS RCX (Robotics Invention System) through the infrared tower: the USB tower
// (0694:0001, WebUSB) or the serial tower (9713, Web Serial at 2400 baud, odd parity).
// Driven live with direct commands; programs run in the app. Written from facts (opcodes and
// framing as in Kekoa Proudfoot's "RCX Internals" and the nqc sources, USB tower requests as
// in the Linux legousbtower driver and BrickCode Studio's notes) — no code copied.
//
// A message on the air:  55 FF 00, then every byte followed by its complement, then the sum of
// the bytes (mod 256) and its complement. The first byte is the opcode; bit 3 (0x08) of it
// toggles from one command to the next, so the RCX can tell a new command from a repeat.
// The reply's opcode is the complement of the command's (0x10 → 0xEF).
// The serial tower hears its own message: that echo comes back first and is skipped.
//
// Ports: motors A, B, C = 0, 1, 2; sensors 1, 2, 3 = 0, 1, 2. Motor power has 8 steps (0..7),
// plus a direction and on / off (brake) / float. No rotation sensors in the motors.
import { t } from '../i18n/index.js';
import { RawSerialTransport } from './transport.js';
import { fieldBrick } from './simulator.js';

export const RCX_TOWER_USB = { vendorId: 0x0694, productId: 0x0001 };

export const OP = {
  ALIVE: 0x10,
  GET_VALUE: 0x12, // source, argument → value (int16)
  SET_POWER: 0x13, // motors, source (2 = constant), 0..7
  GET_VERSIONS: 0x15, // key 1 3 5 7 11 → ROM and firmware versions
  SET_MOTORS: 0x21, // bits 0-2 motors; 0x80 on, 0x40 off (brake), neither = float
  PLAY_TONE: 0x23, // frequency (int16, Hz), duration (1/100 s)
  GET_BATTERY: 0x30, // → mV (int16)
  SET_SENSOR_TYPE: 0x32, // sensor, type
  SET_SENSOR_MODE: 0x42, // sensor, mode (bits 5-7) | slope
  STOP_ALL: 0x50, // stop every task
  PLAY_SOUND: 0x51, // 0..5
  CLEAR_SOUND: 0x80,
  SET_DIRECTION: 0xe1, // bits 0-2 motors; 0x80 forward, 0x40 flip, neither = reverse
  // firmware download: delete (key 1 3 5 7 11), start (address, checksum, 0), blocks, unlock ("LEGO®")
  TRANSFER_DATA: 0x45, // block number (0 = the last), length, data, sum of the data
  DELETE_FIRMWARE: 0x65,
  START_FIRMWARE: 0x75,
  UNLOCK_FIRMWARE: 0xa5, // → "Just a bit off the block!"
  SET_TX_RANGE: 0x31, // 0 short, 1 long
  SET_POWER_DOWN: 0xb1, // minutes, 0 = never
  SELECT_PROGRAM: 0x91, // slot 0..4
  START_TASK: 0x71, // task 0..9
  SET_MESSAGE: 0xf7, // 0..255 to the other RCX around (no reply)
  UPLOAD_DATALOG: 0xa4, // first entry, count (≤ 50) → 3 bytes an entry: kind, value (int16)
};
// datalog entry kinds: variables 0x00–0x1f, timers 0x20–0x23, sensors 0x40–0x42, the watch 0x80;
// entry 0 is the header: 0xff, the number of entries with itself (as nqc reads it)
export const DATALOG = { HEADER: 0xff, CHUNK: 50 };
export function datalogKind(k) {
  if (k <= 0x1f) return { kind: 'variable', n: k };
  if (k >= 0x20 && k <= 0x23) return { kind: 'timer', n: k - 0x20 };
  if (k >= 0x40 && k <= 0x42) return { kind: 'sensor', n: k - 0x40 + 1 };
  if (k === 0x80) return { kind: 'watch', n: 0 };
  return { kind: 'other', n: k };
}
/**
 * The datalog as plain lines, one per entry ("Sensor 1: 45"), like `nqc -datalog_full` and BricxCC write it,
 * so tools made for those files read it. Always in English: it is a file format.
 */
export function datalogText(entries) {
  const name = { variable: 'Variable', timer: 'Timer', sensor: 'Sensor', other: 'Source' };
  return entries.map((e) => (e.kind === 'watch' ? `Watch: ${e.value}` : `${name[e.kind] ?? 'Source'} ${e.n}: ${e.value}`)).join('\n') + (entries.length ? '\n' : '');
}
// bytes of the reply (opcode included) for the commands that answer with data
const REPLY_LEN = { [OP.GET_VALUE]: 3, [OP.GET_BATTERY]: 3, [OP.GET_VERSIONS]: 9, [OP.TRANSFER_DATA]: 2, [OP.START_FIRMWARE]: 2, [OP.UNLOCK_FIRMWARE]: 26 };
export const FIRMWARE_KEY = [1, 3, 5, 7, 11];
export const UNLOCK_KEY = [0x4c, 0x45, 0x47, 0x4f, 0xae];
const FIRMWARE_BLOCK = 200;
// the RCX checks the sum of the first 19456 bytes of the image only
const FIRMWARE_SUM_LEN = 19456;

/**
 * A firmware file (.lgo: Motorola S-records, text) → { data, start }: the image from its lowest
 * address up and the address it starts at. Throws on a file without S1 records.
 */
export function parseSrec(text) {
  const bytes = new Map();
  let start = 0x8000;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('S1')) {
      const count = parseInt(line.slice(2, 4), 16);
      let addr = parseInt(line.slice(4, 8), 16);
      for (let i = 0; i < count - 3; i++) bytes.set(addr++, parseInt(line.slice(8 + i * 2, 10 + i * 2), 16));
    } else if (line.startsWith('S9')) start = parseInt(line.slice(4, 8), 16);
  }
  if (!bytes.size) throw new Error('not a firmware file');
  const lo = Math.min(...bytes.keys());
  const hi = Math.max(...bytes.keys());
  if (hi - lo > 0x10000) throw new Error('not a firmware file');
  const data = new Uint8Array(hi - lo + 1);
  for (const [a, b] of bytes) data[a - lo] = b;
  return { data, start };
}
export const SOURCE = { CONSTANT: 2, SENSOR_VALUE: 9, SENSOR_RAW: 12 };
export const SENSOR_TYPE = { RAW: 0, TOUCH: 1, TEMPERATURE: 2, LIGHT: 3, ROTATION: 4 };
export const SENSOR_MODE = { RAW: 0x00, BOOLEAN: 0x20, TRANSITIONS: 0x40, PERIODS: 0x60, PERCENT: 0x80, CELSIUS: 0xa0, FAHRENHEIT: 0xc0, ANGLE: 0xe0 };
export const TOGGLE = 0x08;
const SOUNDS = 6; // built-in: click, beep, sweep down, sweep up, error, fast sweep up

/** The bytes on the air for one message (opcode already carrying its toggle bit). */
export function rcxFrame(bytes) {
  const out = [0x55, 0xff, 0x00];
  let sum = 0;
  for (const b of bytes) {
    out.push(b & 0xff, ~b & 0xff);
    sum += b;
  }
  out.push(sum & 0xff, ~sum & 0xff);
  return Uint8Array.from(out);
}

/**
 * Pulls messages out of the byte stream from the tower. `want(op, at)` says how many bytes
 * (opcode included) a message starting with `op` has, or 0 for "not one we wait for" (an echo,
 * noise): then it is skipped; at(i) is byte i of the message if it is already there (a message
 * may say its own length), null to wait for more. Each complete message with a good checksum
 * goes to onmessage.
 */
export class RcxReader {
  constructor(want, onmessage) {
    this.want = want;
    this.onmessage = onmessage;
    this.buf = [];
  }

  push(chunk) {
    for (const b of chunk) this.buf.push(b);
    for (;;) {
      const start = this._preamble();
      if (start < 0) {
        // keep a possible start of a preamble (55 or 55 FF) for the next chunk
        this.buf = this.buf.slice(-2);
        return;
      }
      this.buf = this.buf.slice(start);
      const got = this._message();
      if (got === null) return; // not all there yet
      this.buf = this.buf.slice(got);
    }
  }

  _preamble() {
    for (let i = 0; i + 2 < this.buf.length; i++) if (this.buf[i] === 0x55 && this.buf[i + 1] === 0xff && this.buf[i + 2] === 0x00) return i;
    return -1;
  }

  /** How many bytes to drop (a message or a bad start), or null to wait for more. */
  _message() {
    const b = this.buf;
    if (b.length < 5) return null;
    const op = b[3];
    if (b[4] !== (~op & 0xff)) return 3; // not a message: look for the next preamble
    const n = this.want(op, (i) => (b.length > 3 + 2 * i ? b[3 + 2 * i] : undefined));
    if (n === null) return null;
    // an echo of our own command or a message nobody waits for: drop its opcode and go on
    if (!n) return 5;
    const end = 3 + 2 * (n + 1);
    if (b.length < end) return null;
    const data = [];
    let sum = 0;
    for (let i = 0; i <= n; i++) {
      const v = b[3 + 2 * i];
      if (b[4 + 2 * i] !== (~v & 0xff)) return 3;
      if (i < n) {
        data.push(v);
        sum += v;
      } else if ((sum & 0xff) !== v) return 3;
    }
    this.onmessage(Uint8Array.from(data));
    return end;
  }
}

/** −100..100 % → { on, dir, level 0..7 } (0 % = off). */
export function rcxPower(p) {
  p = Math.max(-100, Math.min(100, Math.round(Number(p) || 0)));
  if (!p) return { on: false, dir: 1, level: 0 };
  return { on: true, dir: p > 0 ? 1 : -1, level: Math.max(0, Math.ceil((Math.abs(p) * 8) / 100) - 1) };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- transports

/** The USB tower over WebUSB: vendor control requests to set it up, then raw bytes both ways (onbytes). */
export class RcxUsbTowerTransport {
  static REQ = { SET_PARM: 0x02, FLUSH: 0x03, RESET: 0x04, SET_TX_SPEED: 0xef, SET_RX_SPEED: 0xf1, GET_TX_STATE: 0xf2, GET_VERSION: 0xfd };
  static PARM = { MODE: 0x01, RANGE: 0x02 };

  constructor() {
    this.device = null;
    this.onbytes = null;
    this.ondisconnect = null;
    this._closing = false;
    this._onUsbGone = (e) => {
      if (e.device !== this.device || this._closing) return;
      this._closing = true;
      this.ondisconnect?.();
    };
  }

  static isSupported() {
    return typeof navigator !== 'undefined' && 'usb' in navigator;
  }

  get label() {
    return t('connect.rcxUsbTower');
  }

  get name() {
    return 'RCX';
  }

  _req(request, value = 0, index = 0, length = 8) {
    return this.device.controlTransferIn({ requestType: 'vendor', recipient: 'device', request, value, index }, length);
  }

  /** Long (3) or short (1) infrared range of the tower. */
  setRange(long) {
    return this._req(RcxUsbTowerTransport.REQ.SET_PARM, RcxUsbTowerTransport.PARM.RANGE, long ? 0x03 : 0x01, 6);
  }

  async open() {
    const R = RcxUsbTowerTransport.REQ;
    const P = RcxUsbTowerTransport.PARM;
    this.device = await navigator.usb.requestDevice({ filters: [RCX_TOWER_USB] });
    await this.device.open();
    if (this.device.configuration === null) await this.device.selectConfiguration(1);
    await this.device.claimInterface(0);
    const alt = this.device.configuration.interfaces[0].alternate;
    this._in = alt.endpoints.find((e) => e.direction === 'in')?.endpointNumber ?? 1;
    this._out = alt.endpoints.find((e) => e.direction === 'out')?.endpointNumber ?? 2;
    this._packet = alt.endpoints.find((e) => e.direction === 'out')?.packetSize || 8;
    await this._req(R.RESET, 0, 0, 4);
    await sleep(300);
    await this._req(R.FLUSH, 0x03, 0, 4);
    await this._req(R.SET_PARM, P.MODE, 0x02, 6); // infrared (not VLL)
    await this._req(R.SET_PARM, P.RANGE, 0x03, 6); // long range
    await this._req(R.SET_TX_SPEED, 0x08, 0, 6); // 2400 baud
    await this._req(R.SET_RX_SPEED, 0x08, 0, 6);
    navigator.usb.addEventListener('disconnect', this._onUsbGone);
    this._readLoop();
  }

  async _readLoop() {
    while (!this._closing && this.device?.opened) {
      try {
        const r = await this.device.transferIn(this._in, 64);
        if (r.data?.byteLength) this.onbytes?.(new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength).slice());
      } catch (e) {
        if (this._closing) return;
        await sleep(20); // a stall or a timeout: try again
      }
    }
  }

  async _txIdle(ms = 1500) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const r = await this._req(RcxUsbTowerTransport.REQ.GET_TX_STATE, 0, 0, 6).catch(() => null);
      if (r?.data?.byteLength >= 5 && r.data.getUint8(4) === 0x01) return;
      await sleep(10);
    }
  }

  async send(bytes) {
    await this._txIdle();
    for (let off = 0; off < bytes.length; off += this._packet) {
      await this.device.transferOut(this._out, bytes.slice(off, off + this._packet));
      if (off + this._packet < bytes.length) await sleep(4);
    }
  }

  async close() {
    this._closing = true;
    navigator.usb?.removeEventListener('disconnect', this._onUsbGone);
    try {
      await this.device?.releaseInterface(0);
    } catch {}
    try {
      await this.device?.close();
    } catch {}
  }
}

/** The serial tower (9713, its own 9 V battery) on a COM port or a USB-serial adapter. */
export class RcxSerialTowerTransport extends RawSerialTransport {
  get label() {
    return t('connect.rcxSerialTower');
  }

  get name() {
    return 'RCX';
  }

  async open() {
    this.port = await navigator.serial.requestPort({});
    await this.port.open({ baudRate: 2400, dataBits: 8, parity: 'odd', stopBits: 1 });
    this.writer = this.port.writable.getWriter();
    this._readLoop();
  }
}

// ---------------------------------------------------------------- the brick

/** The RCX (client contract: lib/bricks/registry.js). */
export class Rcx {
  constructor(transport) {
    this.t = transport;
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.traffic = [];
    this.soundCount = SOUNDS;
    this.toggle = 0;
    this.needsFirmware = false;
    this._chain = Promise.resolve();
    this._wait = null; // { op, resolve }
    this.motors = [0, 1, 2].map(() => ({ on: false, dir: 1, level: -1, brake: true })); // what the RCX was told
    this.want = [0, 1, 2].map(() => ({ on: false, dir: 1, level: 0 })); // what the app wants
    this._flushing = null;
    this.sensors = [null, null, null]; // [type, mode] set on the brick
    this.reader = new RcxReader(
      (op) => (this._wait && op === (~this._wait.op & 0xff) ? this._wait.n : 0),
      (msg) => this._wait?.resolve(msg),
    );
    transport.onbytes = (b) => {
      this._log('rx', b);
      this.reader.push(b);
    };
    transport.ondisconnect = () => this.ondisconnect?.();
  }

  _log(dir, bytes) {
    this.traffic.push({ dir, hex: Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' '), at: Date.now() });
    if (this.traffic.length > 200) this.traffic.splice(0, this.traffic.length - 200);
  }

  /**
   * Send one command and wait for its reply (the data after the opcode). Commands go one at a
   * time; a lost message (infrared!) is sent again with the same toggle bit, so a command that
   * did arrive is not done twice.
   */
  command(op, params = [], { timeout = 400, retries = 3, replyLen, noReply = false } = {}) {
    const run = async () => {
      const code = op | (this.toggle ? TOGGLE : 0);
      const frame = rcxFrame([code, ...params]);
      if (noReply) {
        this._log('tx', frame);
        await this.t.send(frame);
        this.toggle ^= 1;
        await sleep(100); // the message is on air for a while: the next one waits
        return new Uint8Array(0);
      }
      for (let i = 0; i < retries; i++) {
        const reply = new Promise((resolve) => {
          const timer = setTimeout(() => resolve(null), timeout);
          this._wait = {
            op: code,
            n: replyLen ?? REPLY_LEN[op] ?? 1,
            resolve: (msg) => {
              clearTimeout(timer);
              resolve(msg);
            },
          };
        });
        this._log('tx', frame);
        await this.t.send(frame);
        const msg = await reply;
        this._wait = null;
        if (msg) {
          this.toggle ^= 1;
          return msg.slice(1);
        }
      }
      this.toggle ^= 1;
      throw new Error(t('rcx.noAnswer'));
    };
    const p = this._chain.then(run);
    this._chain = p.catch(() => {});
    return p;
  }

  async connect() {
    await this.t.open();
    try {
      await this.command(OP.ALIVE, [], { timeout: 600, retries: 4 });
    } catch (e) {
      await this.t.close().catch(() => {});
      throw e;
    }
    // without a firmware (after new batteries) the brick only takes a firmware download
    await this.getFirmwareVersion().catch(() => {});
    // the RCX switches itself off after a quiet while: a "still there?" now and then
    this._alive = setInterval(() => {
      if (!this._flushing && !this._busy) this.command(OP.ALIVE, [], { retries: 1 }).catch(() => {});
    }, 30000);
  }

  async disconnect() {
    clearInterval(this._alive);
    try {
      await this.stopAllMotors();
    } catch {}
    await this.t.close();
  }

  async getDeviceInfo() {
    return { name: 'RCX' };
  }

  // ---- settings, programs stored on the brick, the datalog (feature rcxTools)

  /** Long or short infrared range: the brick's and the USB tower's. */
  async setRange(long) {
    await this.command(OP.SET_TX_RANGE, [long ? 1 : 0]);
    await this.t.setRange?.(long);
  }

  /** The brick switches itself off after `minutes` without a program (0 = never). */
  setPowerDown(minutes) {
    return this.command(OP.SET_POWER_DOWN, [Math.max(0, Math.min(255, Math.round(minutes)))]);
  }

  /** Run program 1..5 kept on the brick (written there by RIS, NQC, BricxCC…). */
  async runProgram(slot) {
    await this.command(OP.SELECT_PROGRAM, [Math.max(0, Math.min(4, slot - 1))]);
    await this.command(OP.START_TASK, [0]);
  }

  stopPrograms() {
    return this.command(OP.STOP_ALL);
  }

  /** A message 1..255 for programs on this and other RCX around. */
  sendMessage(n) {
    return this.command(OP.SET_MESSAGE, [Math.max(0, Math.min(255, Math.round(n)))], { noReply: true });
  }

  /**
   * What a program on the brick logged: [{ kind, n, value }] (lib/rcx.js datalogKind).
   * onprogress(done, total) after every piece.
   */
  async readDatalog(onprogress = () => {}) {
    this._busy = true;
    try {
      const entries = async (from, count) => {
        const r = await this.command(OP.UPLOAD_DATALOG, [from & 0xff, from >> 8, count & 0xff, count >> 8], { replyLen: 1 + 3 * count, timeout: 800 });
        return Array.from({ length: count }, (_, i) => ({ k: r[i * 3], v: (r[i * 3 + 1] | (r[i * 3 + 2] << 8)) << 16 >> 16 }));
      };
      const [head] = await entries(0, 1);
      const total = head.k === DATALOG.HEADER ? Math.max(0, head.v - 1) : 0;
      const out = [];
      for (let from = 1; from <= total; from += DATALOG.CHUNK) {
        const count = Math.min(DATALOG.CHUNK, total - from + 1);
        for (const e of await entries(from, count)) out.push({ ...datalogKind(e.k), value: e.v });
        onprogress(out.length, total);
      }
      return out;
    } finally {
      this._busy = false;
    }
  }

  /**
   * Write a firmware (.lgo text) to the brick: about 3–5 minutes over infrared. onprogress(done, total)
   * after every block. The brick beeps and shows the walking man when it is done.
   */
  async uploadFirmware(text, onprogress = () => {}) {
    const { data, start } = parseSrec(text);
    let sum = 0;
    for (let i = 0; i < Math.min(data.length, FIRMWARE_SUM_LEN); i++) sum += data[i];
    sum &= 0xffff;
    this._busy = true;
    try {
      await this.command(OP.DELETE_FIRMWARE, FIRMWARE_KEY, { timeout: 3000 });
      await sleep(500);
      const st = await this.command(OP.START_FIRMWARE, [start & 0xff, start >> 8, sum & 0xff, sum >> 8, 0], { timeout: 3000 });
      if (st[0]) throw new Error(t('rcx.firmwareRefused'));
      for (let off = 0, n = 1; off < data.length; off += FIRMWARE_BLOCK, n++) {
        const block = data.subarray(off, off + FIRMWARE_BLOCK);
        const last = off + block.length >= data.length;
        const seq = last ? 0 : n;
        let bsum = 0;
        for (const b of block) bsum += b;
        // a block is ~2 s on the air: wait long enough for the reply, try a few times
        const r = await this.command(OP.TRANSFER_DATA, [seq & 0xff, seq >> 8, block.length & 0xff, block.length >> 8, ...block, bsum & 0xff], { timeout: 4000, retries: 5 });
        if (r[0]) throw new Error(t('rcx.firmwareBlock', { n }));
        onprogress(off + block.length, data.length);
      }
      // the brick checks the image before it answers: give it time
      await this.command(OP.UNLOCK_FIRMWARE, UNLOCK_KEY, { timeout: 8000, retries: 2 }).catch(() => {});
      this.needsFirmware = false;
      this.sensors = [null, null, null];
      for (const m of this.motors) Object.assign(m, { on: false, dir: 1, level: -1, brake: false });
    } finally {
      this._busy = false;
    }
  }

  /** { firmware, protocol }: the firmware's version (or that there is none) and the ROM's. */
  async getFirmwareVersion() {
    const r = await this.command(OP.GET_VERSIONS, FIRMWARE_KEY);
    // ROM major, minor (bytes 0-3), firmware major, minor (bytes 4-7), each big-endian
    const v = (i) => `${(r[i] << 8) | r[i + 1]}.${String((r[i + 2] << 8) | r[i + 3]).padStart(2, '0')}`;
    this.needsFirmware = !(r[4] | r[5] | r[6] | r[7]);
    return { firmware: this.needsFirmware ? t('rcx.noFirmware') : v(4), protocol: `ROM ${v(0)}` };
  }

  // ---- motors: the app's wishes are sent as few commands as possible, the latest wins
  setMotor(port, power) {
    if (!(port >= 0 && port <= 2)) return;
    if (this.needsFirmware) return Promise.reject(new Error(t('rcx.needFirmware')));
    this.want[port] = rcxPower(power);
    return this._flush();
  }

  stopAllMotors() {
    if (this.needsFirmware) return Promise.resolve();
    for (const w of this.want) Object.assign(w, { on: false });
    for (const m of this.motors) m.brake = false; // brake all three again, even if already off
    return this._flush();
  }

  _flush() {
    // one flush at a time; wishes that come meanwhile go in the next one
    if (this._flushing) return (this._next ??= this._flushing.then(() => ((this._next = null), this._flush())));
    this._flushing = this._sendMotors().finally(() => (this._flushing = null));
    return this._flushing;
  }

  async _sendMotors() {
    const mask = (f) => [0, 1, 2].filter(f).reduce((m, i) => m | (1 << i), 0);
    // power: one command per level
    for (const level of new Set(this.want.filter((w) => w.on).map((w) => w.level))) {
      const m = mask((i) => this.want[i].on && this.want[i].level === level && this.motors[i].level !== level);
      if (m) {
        await this.command(OP.SET_POWER, [m, SOURCE.CONSTANT, level]);
        for (let i = 0; i < 3; i++) if (m & (1 << i)) this.motors[i].level = level;
      }
    }
    for (const dir of [1, -1]) {
      const m = mask((i) => this.want[i].on && this.want[i].dir === dir && this.motors[i].dir !== dir);
      if (m) {
        await this.command(OP.SET_DIRECTION, [m | (dir > 0 ? 0x80 : 0)]);
        for (let i = 0; i < 3; i++) if (m & (1 << i)) this.motors[i].dir = dir;
      }
    }
    const on = mask((i) => this.want[i].on && !this.motors[i].on);
    if (on) {
      await this.command(OP.SET_MOTORS, [on | 0x80]);
      for (let i = 0; i < 3; i++) if (on & (1 << i)) Object.assign(this.motors[i], { on: true, brake: false });
    }
    const off = mask((i) => !this.want[i].on && (this.motors[i].on || !this.motors[i].brake));
    if (off) {
      await this.command(OP.SET_MOTORS, [off | 0x40]);
      for (let i = 0; i < 3; i++) if (off & (1 << i)) Object.assign(this.motors[i], { on: false, brake: true });
    }
  }

  // ---- sensors
  async setSensor(port, type, mode) {
    if (this.needsFirmware) throw new Error(t('rcx.needFirmware'));
    const s = this.sensors[port];
    if (s && s[0] === type && s[1] === mode) return;
    await this.command(OP.SET_SENSOR_TYPE, [port, type]);
    await this.command(OP.SET_SENSOR_MODE, [port, mode]);
    this.sensors[port] = [type, mode];
  }

  async getValue(source, arg) {
    const r = await this.command(OP.GET_VALUE, [source, arg]);
    return new Int16Array(Uint8Array.of(r[0], r[1]).buffer)[0];
  }

  readSensor(port) {
    return this.getValue(SOURCE.SENSOR_VALUE, port);
  }

  async getBatteryMv() {
    if (this.needsFirmware) return null;
    const r = await this.command(OP.GET_BATTERY);
    return r[0] | (r[1] << 8);
  }

  // ---- sound
  playTone(hz, ms) {
    const f = Math.max(31, Math.min(20000, Math.round(hz)));
    return this.command(OP.PLAY_TONE, [f & 0xff, f >> 8, Math.max(1, Math.min(255, Math.round(ms / 10)))]);
  }

  stopSound() {
    return this.command(OP.CLEAR_SOUND).catch(() => {});
  }

  /** Built-in sound 1..6. */
  playSound(n) {
    return this.command(OP.PLAY_SOUND, [Math.max(0, Math.min(SOUNDS - 1, n - 1))]);
  }
}

// ---------------------------------------------------------------- simulator

/**
 * A simulated RCX behind a USB tower, on the shared field: motors A (left) and C (right),
 * like the Roverbot of the Constructopedia. It answers the same messages as the real one
 * (no echo, like the USB tower).
 */
export class RcxSimTransport {
  constructor({ robot = 1 } = {}) {
    this.robot = robot;
    this.onbytes = null;
    this.ondisconnect = null;
    this.name = 'RCX (sim)';
    this.types = [0, 0, 0];
    this.modes = [0, 0, 0];
    this.reader = null;
  }

  static isSupported() {
    return true;
  }

  get label() {
    return t('connect.sim');
  }

  async open() {
    this.world = fieldBrick(this.robot, 3);
    this.world.drive = { ...this.world.drive, left: 0, right: 2, dirLeft: 1, dirRight: 1, synced: null };
    this.world.start();
    this.motors = [0, 1, 2].map(() => ({ on: false, dir: 1, level: 7 }));
    // commands are 1..6 bytes; the opcode (toggle bit cleared) tells how many
    const LEN = { 0x10: 1, 0x12: 3, 0x13: 4, 0x15: 6, 0x21: 2, 0x23: 4, 0x30: 1, 0x32: 3, 0x42: 3, 0x50: 1, 0x51: 2, 0x80: 1, 0xe1: 2, 0x65: 6, 0x75: 6, 0xa5: 6, 0x31: 2, 0xb1: 2, 0x91: 2, 0x71: 2, 0xf7: 2, 0xa4: 5 };
    // a data block says its own length (bytes 3-4 of the message)
    const want = (op, at) => {
      if ((op & ~TOGGLE) !== OP.TRANSFER_DATA) return LEN[op & ~TOGGLE] ?? 0;
      if (at(4) === undefined) return null;
      return 6 + (at(3) | (at(4) << 8)); // opcode, block number, length, data, sum
    };
    this.reader = new RcxReader(want, (m) => this._handle(m));
    this.firmware = true; // a simulated brick always has one
    // what a program on it "logged": the light sensor on 2 and timer 0, as a RIS datalog would hold them
    this.datalog = Array.from({ length: 60 }, (_, i) => (i % 2 ? [0x20, i * 5] : [0x41, 40 + Math.round(15 * Math.sin(i / 6))]));
    this.settings = { range: 1, powerDown: 15, program: null, task: null, message: null };
  }

  _reply(bytes) {
    const frame = rcxFrame(bytes);
    setTimeout(() => this.onbytes?.(frame), 5);
  }

  _apply() {
    for (let i = 0; i < 3; i++) {
      const m = this.motors[i];
      const power = m.on ? m.dir * Math.round(((m.level + 1) * 100) / 8) : 0;
      Object.assign(this.world.motors[i], { power, run: m.on ? 0x20 : 0, limit: 0, tacho: 0 });
    }
  }

  _value(port) {
    const type = this.types[port];
    const mode = this.modes[port] & 0xe0;
    if (type === SENSOR_TYPE.TOUCH) return this.world.bumped ? 1 : 0;
    if (type === SENSOR_TYPE.LIGHT) return mode === SENSOR_MODE.PERCENT ? (this.world.onLine() ? 32 : 58) : 700;
    if (type === SENSOR_TYPE.TEMPERATURE) return mode === SENSOR_MODE.FAHRENHEIT ? 707 : 215;
    if (type === SENSOR_TYPE.ROTATION) return Math.round((this.world.motors[1].rot / 360) * 16);
    return 1023;
  }

  _handle(m) {
    const op = m[0] & ~TOGGLE;
    const re = ~m[0] & 0xff;
    const forEach = (mask, f) => [0, 1, 2].forEach((i) => mask & (1 << i) && f(this.motors[i], i));
    switch (op) {
      case OP.SET_POWER:
        forEach(m[1], (x) => (x.level = Math.max(0, Math.min(7, m[3]))));
        this._apply();
        break;
      case OP.SET_DIRECTION:
        forEach(m[1], (x) => (x.dir = m[1] & 0x80 ? 1 : m[1] & 0x40 ? -x.dir : -1));
        this._apply();
        break;
      case OP.SET_MOTORS:
        forEach(m[1], (x) => (x.on = !!(m[1] & 0x80)));
        this._apply();
        break;
      case OP.SET_SENSOR_TYPE:
        this.types[m[1]] = m[2];
        break;
      case OP.SET_SENSOR_MODE:
        this.modes[m[1]] = m[2];
        break;
      case OP.GET_VALUE: {
        const v = m[1] === SOURCE.SENSOR_VALUE ? this._value(m[2]) : 0;
        return this._reply([re, v & 0xff, (v >> 8) & 0xff]);
      }
      case OP.GET_BATTERY:
        return this._reply([re, 0x10, 0x22]); // 8720 mV
      case OP.GET_VERSIONS:
        return this._reply([re, 0, 3, 0, 1, 0, this.firmware ? 3 : 0, 0, this.firmware ? 9 : 0]);
      case OP.DELETE_FIRMWARE:
        this.firmware = false;
        break;
      case OP.START_FIRMWARE:
      case OP.TRANSFER_DATA:
        return this._reply([re, 0]);
      case OP.UNLOCK_FIRMWARE:
        this.firmware = true;
        return this._reply([re, ...Array.from('Just a bit off the block!', (c) => c.charCodeAt(0))]);
      case OP.PLAY_TONE:
        this.world.tones.push({ hz: m[1] | (m[2] << 8), ms: m[3] * 10 });
        break;
      case OP.STOP_ALL:
        this.settings.task = null;
        break;
      case OP.SET_TX_RANGE:
        this.settings.range = m[1];
        break;
      case OP.SET_POWER_DOWN:
        this.settings.powerDown = m[1];
        break;
      case OP.SELECT_PROGRAM:
        this.settings.program = m[1];
        break;
      case OP.START_TASK:
        this.settings.task = m[1];
        break;
      case OP.SET_MESSAGE:
        this.settings.message = m[1];
        return; // a message for other bricks: no reply
      case OP.UPLOAD_DATALOG: {
        const from = m[1] | (m[2] << 8);
        const count = m[3] | (m[4] << 8);
        const all = [[DATALOG.HEADER, this.datalog.length + 1], ...this.datalog];
        const body = [];
        for (let i = from; i < from + count; i++) {
          const [k, v] = all[i] ?? [0, 0];
          body.push(k, v & 0xff, (v >> 8) & 0xff);
        }
        return this._reply([re, ...body]);
      }
    }
    this._reply([re]);
  }

  async send(bytes) {
    this.reader.push(bytes);
  }

  async close() {
    for (const m of this.world?.motors ?? []) Object.assign(m, { power: 0, run: 0, limit: 0 });
    this.world?.stop();
  }
}
