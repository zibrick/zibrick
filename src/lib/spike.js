// LEGO SPIKE Prime / SPIKE Essential / MINDSTORMS Robot Inventor hubs with the
// SPIKE App 3 firmware, over Bluetooth LE.
//
// Written from LEGO's published protocol, "SPIKE Prime protocol 1.0"
// (https://lego.github.io/spike-prime-docs/, examples Apache-2.0). Not yet
// tried on a real hub: the Brick tab has a packet log for checking.
//
// What the protocol offers (and so what Zibrick does with a SPIKE hub):
//   - telemetry: battery, IMU, what is plugged into ports A–F and its readings
//   - uploading a MicroPython program into a slot, starting and stopping it
//   - console output of the running program
// There is no documented message to run a motor directly, so there is no live
// driving: block programs are compiled to MicroPython and run on the hub.
//
// Framing: every message is COBS-encoded (escaping 0x00, 0x01 and 0x02),
// XORed with 0x03 and ended with 0x02. An optional leading 0x01 marks a
// high-priority message.

import { t } from '../i18n/index.js';

export const SPIKE_SERVICE = '0000fd02-0000-1000-8000-00805f9b34fb';
export const SPIKE_RX = '0000fd02-0001-1000-8000-00805f9b34fb'; // we write (without response)
export const SPIKE_TX = '0000fd02-0002-1000-8000-00805f9b34fb'; // the hub notifies

export const MSG = {
  INFO_REQ: 0x00, INFO_RES: 0x01,
  START_FILE_UPLOAD_REQ: 0x0c, START_FILE_UPLOAD_RES: 0x0d,
  TRANSFER_CHUNK_REQ: 0x10, TRANSFER_CHUNK_RES: 0x11,
  SET_NAME_REQ: 0x16, SET_NAME_RES: 0x17,
  GET_NAME_REQ: 0x18, GET_NAME_RES: 0x19,
  UUID_REQ: 0x1a, UUID_RES: 0x1b,
  PROGRAM_FLOW_REQ: 0x1e, PROGRAM_FLOW_RES: 0x1f, PROGRAM_FLOW_NOTE: 0x20,
  CONSOLE_NOTE: 0x21,
  DEVICE_NOTE_REQ: 0x28, DEVICE_NOTE_RES: 0x29,
  TUNNEL: 0x32,
  DEVICE_NOTE: 0x3c,
  CLEAR_SLOT_REQ: 0x46, CLEAR_SLOT_RES: 0x47,
};

/** Device messages inside a DeviceNotification: id → size in bytes (id included). */
export const DEVICE = {
  BATTERY: 0x00, IMU: 0x01, MATRIX5X5: 0x02,
  MOTOR: 0x0a, FORCE: 0x0b, COLOR: 0x0c, DISTANCE: 0x0d, MATRIX3X3: 0x0e,
};
const DEVICE_SIZE = { 0x00: 2, 0x01: 21, 0x02: 26, 0x0a: 12, 0x0b: 4, 0x0c: 9, 0x0d: 4, 0x0e: 11 };

export const PORTS = ['A', 'B', 'C', 'D', 'E', 'F'];
export const PROGRAM_FILE = 'program.py';
export const PROGRAM_SLOT = 19; // the last slot, so the user's own programs in 0.. stay untouched

// SPIKE color ids (Color enum) → names in Zibrick's color list / NXT color numbers
export const SPIKE_COLORS = { 0: 'black', 1: 'magenta', 2: 'purple', 3: 'blue', 4: 'azure', 5: 'turquoise', 6: 'green', 7: 'yellow', 8: 'orange', 9: 'red', 10: 'white' };
/** SPIKE color id → the NXT color number blocks compare with (1 black … 6 white), 0 = none. */
export const SPIKE_TO_NXT_COLOR = { 0: 1, 3: 2, 4: 2, 5: 3, 6: 3, 7: 4, 9: 5, 10: 6 };

export const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- COBS

const DELIMITER = 0x02;
const NO_DELIMITER = 0xff;
const MAX_BLOCK = 84;
const XOR = 0x03;

/** COBS encode so that 0x00, 0x01 and 0x02 never appear (LEGO's variant). */
export function cobsEncode(data) {
  const out = [];
  let codeIndex = 0;
  let block = 0;
  const begin = () => {
    codeIndex = out.length;
    out.push(NO_DELIMITER);
    block = 1;
  };
  begin();
  for (const byte of data) {
    if (byte > DELIMITER) {
      out.push(byte);
      block++;
    }
    if (byte <= DELIMITER || block > MAX_BLOCK) {
      if (byte <= DELIMITER) out[codeIndex] = byte * MAX_BLOCK + block + DELIMITER;
      begin();
    }
  }
  out[codeIndex] = block + DELIMITER;
  return Uint8Array.from(out);
}

export function cobsDecode(data) {
  const out = [];
  const unescape = (code) => {
    if (code === 0xff) return [null, MAX_BLOCK + 1];
    let value = Math.floor((code - DELIMITER) / MAX_BLOCK);
    let block = (code - DELIMITER) % MAX_BLOCK;
    if (block === 0) {
      block = MAX_BLOCK;
      value--;
    }
    return [value, block];
  };
  let [value, block] = unescape(data[0]);
  for (let i = 1; i < data.length; i++) {
    block--;
    if (block > 0) {
      out.push(data[i]);
      continue;
    }
    if (value !== null) out.push(value);
    [value, block] = unescape(data[i]);
  }
  return Uint8Array.from(out);
}

/** Message → frame on the wire. */
export function pack(message) {
  const enc = cobsEncode(message);
  const frame = new Uint8Array(enc.length + 1);
  for (let i = 0; i < enc.length; i++) frame[i] = enc[i] ^ XOR;
  frame[enc.length] = DELIMITER;
  return frame;
}

/** Frame (with its trailing 0x02, maybe a leading 0x01) → message. */
export function unpack(frame) {
  const start = frame[0] === 0x01 ? 1 : 0;
  const body = frame.slice(start, frame.length - 1).map((b) => b ^ XOR);
  return cobsDecode(body);
}

/** Collects notification fragments into whole frames. */
export class FrameReader {
  constructor(onMessage) {
    this.buf = [];
    this.onMessage = onMessage;
  }

  push(bytes) {
    for (const b of bytes) {
      if (b === 0x01 && this.buf.length) this.buf = []; // a high-priority message interrupts: start over
      this.buf.push(b);
      if (b === DELIMITER) {
        const frame = Uint8Array.from(this.buf);
        this.buf = [];
        if (frame.length > 1 && !(frame.length === 2 && frame[0] === 0x01)) {
          try {
            this.onMessage(unpack(frame));
          } catch {
            /* broken frame: skip */
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------- CRC-32

const CRC_TABLE = (() => {
  const tb = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tb[n] = c >>> 0;
  }
  return tb;
})();

/**
 * CRC-32 (zlib) of data padded with zeros to a multiple of 4 bytes, continuing
 * from `seed` — the same as LEGO's example crc(data, seed) built on binascii.crc32.
 */
export function crc32(data, seed = 0) {
  const pad = (4 - (data.length % 4)) % 4;
  let c = (seed ^ 0xffffffff) >>> 0;
  for (let i = 0; i < data.length + pad; i++) c = CRC_TABLE[(c ^ (i < data.length ? data[i] : 0)) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---------------------------------------------------------------- messages

const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder();

function cstring(s, size) {
  const b = utf8.encode(s);
  if (b.length > size - 1) throw new Error(t('spike.nameTooLong', { n: size - 1 }));
  const out = new Uint8Array(b.length + 1);
  out.set(b);
  return out;
}
const readCString = (bytes, from = 1) => {
  let end = from;
  while (end < bytes.length && bytes[end]) end++;
  return fromUtf8.decode(bytes.slice(from, end));
};

function build(id, fields) {
  const parts = [Uint8Array.of(id)];
  for (const [type, v] of fields) {
    if (type === 'bytes') parts.push(v);
    else {
      const size = { u8: 1, u16: 2, u32: 4 }[type];
      const b = new Uint8Array(size);
      const dv = new DataView(b.buffer);
      if (size === 1) dv.setUint8(0, v);
      else if (size === 2) dv.setUint16(0, v, true);
      else dv.setUint32(0, v >>> 0, true);
      parts.push(b);
    }
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export const REQ = {
  info: () => Uint8Array.of(MSG.INFO_REQ),
  getName: () => Uint8Array.of(MSG.GET_NAME_REQ),
  setName: (name) => build(MSG.SET_NAME_REQ, [['bytes', cstring(name, 30)]]),
  deviceNotifications: (ms) => build(MSG.DEVICE_NOTE_REQ, [['u16', ms]]),
  clearSlot: (slot) => Uint8Array.of(MSG.CLEAR_SLOT_REQ, slot),
  startFileUpload: (name, slot, crc) => build(MSG.START_FILE_UPLOAD_REQ, [['bytes', cstring(name, 32)], ['u8', slot], ['u32', crc]]),
  transferChunk: (runningCrc, chunk) => build(MSG.TRANSFER_CHUNK_REQ, [['u32', runningCrc], ['u16', chunk.length], ['bytes', chunk]]),
  programFlow: (stop, slot) => Uint8Array.of(MSG.PROGRAM_FLOW_REQ, stop ? 1 : 0, slot),
  tunnel: (payload) => build(MSG.TUNNEL, [['u16', payload.length], ['bytes', payload]]),
};

/** Parse one message from the hub into { id, ... }. */
export function parseMessage(m) {
  const dv = new DataView(m.buffer, m.byteOffset, m.byteLength);
  const id = m[0];
  switch (id) {
    case MSG.INFO_RES:
      return {
        id,
        rpc: `${m[1]}.${m[2]}.${dv.getUint16(3, true)}`,
        firmware: `${m[5]}.${m[6]}.${dv.getUint16(7, true)}`,
        maxPacket: dv.getUint16(9, true),
        maxMessage: dv.getUint16(11, true),
        maxChunk: dv.getUint16(13, true),
        product: dv.getUint16(15, true),
      };
    case MSG.GET_NAME_RES:
      return { id, name: readCString(m) };
    case MSG.PROGRAM_FLOW_NOTE:
      return { id, stopped: !!m[1] };
    case MSG.CONSOLE_NOTE:
      return { id, text: readCString(m) };
    case MSG.DEVICE_NOTE:
      return { id, devices: parseDevices(m.slice(3, 3 + dv.getUint16(1, true))) };
    case MSG.TUNNEL:
      return { id, payload: m.slice(3, 3 + dv.getUint16(1, true)) };
    case MSG.UUID_RES:
      return { id, uuid: toHex(m.slice(1, 17)) };
    default:
      // status responses: [id, 0 = ok | 1 = not acknowledged]
      return id % 2 === 1 || id === MSG.CLEAR_SLOT_RES ? { id, ok: m[1] === 0 } : { id };
  }
}

/** The device messages of a DeviceNotification payload. */
export function parseDevices(p) {
  const dv = new DataView(p.buffer, p.byteOffset, p.byteLength);
  const out = { battery: null, imu: null, display: null, ports: {} };
  let i = 0;
  while (i < p.length) {
    const type = p[i];
    const size = DEVICE_SIZE[type];
    if (!size || i + size > p.length) break; // unknown: the rest can't be parsed
    const port = p[i + 1];
    switch (type) {
      case DEVICE.BATTERY:
        out.battery = p[i + 1];
        break;
      case DEVICE.IMU:
        out.imu = {
          faceUp: p[i + 1],
          yawFace: p[i + 2],
          yaw: dv.getInt16(i + 3, true),
          pitch: dv.getInt16(i + 5, true),
          roll: dv.getInt16(i + 7, true),
          accel: [dv.getInt16(i + 9, true), dv.getInt16(i + 11, true), dv.getInt16(i + 13, true)],
          gyro: [dv.getInt16(i + 15, true), dv.getInt16(i + 17, true), dv.getInt16(i + 19, true)],
        };
        break;
      case DEVICE.MATRIX5X5:
        out.display = p.slice(i + 1, i + 26);
        break;
      case DEVICE.MOTOR:
        out.ports[port] = {
          kind: 'motor',
          motorType: p[i + 2],
          absolute: dv.getInt16(i + 3, true),
          power: dv.getInt16(i + 5, true),
          speed: dv.getInt8(i + 7),
          position: dv.getInt32(i + 8, true),
        };
        break;
      case DEVICE.FORCE:
        out.ports[port] = { kind: 'force', force: p[i + 2], pressed: p[i + 3] === 1 };
        break;
      case DEVICE.COLOR:
        out.ports[port] = {
          kind: 'color',
          color: dv.getInt8(i + 2),
          rgb: [dv.getUint16(i + 3, true), dv.getUint16(i + 5, true), dv.getUint16(i + 7, true)],
        };
        break;
      case DEVICE.DISTANCE:
        out.ports[port] = { kind: 'distance', mm: dv.getInt16(i + 2, true) };
        break;
      case DEVICE.MATRIX3X3:
        out.ports[port] = { kind: 'matrix', pixels: p.slice(i + 2, i + 11) };
        break;
    }
    i += size;
  }
  return out;
}

// ---------------------------------------------------------------- transport

/** Web Bluetooth link to the hub (service 0xFD02). */
export class SpikeBleTransport {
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
    return this.device?.name || 'SPIKE';
  }

  async open() {
    this.device = await navigator.bluetooth.requestDevice({ filters: [{ services: [SPIKE_SERVICE] }] });
    // the browser hands out the same device object on the next connect: an old listener
    // left on it would report this link's end to the next one
    this._onGone = () => {
      this.device?.removeEventListener('gattserverdisconnected', this._onGone);
      this.ondisconnect?.();
    };
    this.device.addEventListener('gattserverdisconnected', this._onGone);
    const server = await this.device.gatt.connect();
    const service = await server.getPrimaryService(SPIKE_SERVICE);
    this.rx = await service.getCharacteristic(SPIKE_RX);
    const tx = await service.getCharacteristic(SPIKE_TX);
    tx.addEventListener('characteristicvaluechanged', (e) => {
      const v = e.target.value;
      this.onmessage?.(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice());
    });
    await tx.startNotifications();
  }

  async send(bytes) {
    if (this.rx.writeValueWithoutResponse) return this.rx.writeValueWithoutResponse(bytes);
    return this.rx.writeValue(bytes);
  }

  async close() {
    this.device?.removeEventListener('gattserverdisconnected', this._onGone);
    if (this.device?.gatt.connected) this.device.gatt.disconnect();
  }
}

// ---------------------------------------------------------------- client

const RESPONSE_OF = {
  [MSG.INFO_REQ]: MSG.INFO_RES,
  [MSG.GET_NAME_REQ]: MSG.GET_NAME_RES,
  [MSG.SET_NAME_REQ]: MSG.SET_NAME_RES,
  [MSG.DEVICE_NOTE_REQ]: MSG.DEVICE_NOTE_RES,
  [MSG.CLEAR_SLOT_REQ]: MSG.CLEAR_SLOT_RES,
  [MSG.START_FILE_UPLOAD_REQ]: MSG.START_FILE_UPLOAD_RES,
  [MSG.TRANSFER_CHUNK_REQ]: MSG.TRANSFER_CHUNK_RES,
  [MSG.PROGRAM_FLOW_REQ]: MSG.PROGRAM_FLOW_RES,
};

/** Which Zibrick sensor drivers fit a device the hub reports on a port. */
const SENSORS_FOR_KIND = { force: ['touch'], distance: ['ultrasonic'], color: ['colorFull', 'lightActive'], motor: ['motorAngle'] };

export class Spike {
  constructor(transport) {
    this.transport = transport;
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.onconsole = null; // (text) — print() of the program on the hub
    this.onprogram = null; // (running: boolean)
    this.info = null;
    this.telemetry = { battery: null, imu: null, display: null, ports: {}, at: 0 };
    this.programRunning = false;
    this.traffic = []; // packet log: decoded messages
    this._waiters = new Map();
    this._queue = Promise.resolve();
    this._reader = new FrameReader((m) => this._receive(m));
  }

  _log(dir, bytes) {
    // device notifications arrive several times a second: log only the first ones
    if (dir === 'rx' && bytes[0] === MSG.DEVICE_NOTE && (this._noteCount = (this._noteCount ?? 0) + 1) > 3) return;
    this.traffic.push({ dir, hex: toHex(bytes), at: Date.now() });
    if (this.traffic.length > 300) this.traffic.shift();
  }

  async connect() {
    this.transport.onmessage = (bytes) => this._reader.push(bytes);
    this.transport.ondisconnect = () => this.ondisconnect?.();
    await this.transport.open();
    this.info = await this.request(REQ.info());
    this.telemetryOn = await this.request(REQ.deviceNotifications(200))
      .then((r) => r.ok)
      .catch(() => false);
    // the first telemetry says what is plugged in: sensor detection right after connecting needs it
    for (let i = 0; this.telemetryOn && !this.telemetry.at && i < 20; i++) await sleep(50);
    // the simulated hub also lets blocks run in the browser (see lib/spikesim.js)
    this.transport.extend?.(this);
  }

  async disconnect() {
    await this.request(REQ.deviceNotifications(0), { timeout: 500 }).catch(() => {});
    await this.transport.close();
  }

  _receive(m) {
    this._log('rx', m);
    const msg = parseMessage(m);
    const waiter = this._waiters.get(msg.id);
    if (waiter) {
      this._waiters.delete(msg.id);
      waiter(msg);
    }
    switch (msg.id) {
      case MSG.DEVICE_NOTE:
        this.telemetry = { ...msg.devices, battery: msg.devices.battery ?? this.telemetry.battery, imu: msg.devices.imu ?? this.telemetry.imu, at: Date.now() };
        break;
      case MSG.CONSOLE_NOTE:
        this.onconsole?.(msg.text);
        break;
      case MSG.PROGRAM_FLOW_NOTE:
        this.programRunning = !msg.stopped;
        this.onprogram?.(this.programRunning);
        break;
      default:
        if (!waiter) this.onunsolicited?.(msg);
    }
  }

  async _write(message) {
    this._log('tx', message);
    const frame = pack(message);
    const size = this.info?.maxPacket || frame.length;
    for (let i = 0; i < frame.length; i += size) await this.transport.send(frame.slice(i, i + size));
  }

  /** Send a request and wait for its response; requests go one at a time. */
  request(message, { timeout = 5000 } = {}) {
    const run = async () => {
      const want = RESPONSE_OF[message[0]];
      const reply = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this._waiters.delete(want);
          reject(new Error(t('spike.noAnswer')));
        }, timeout);
        this._waiters.set(want, (msg) => {
          clearTimeout(timer);
          resolve(msg);
        });
      });
      await this._write(message);
      return reply;
    };
    const p = this._queue.then(run, run);
    this._queue = p.catch(() => {});
    return p;
  }

  async _ok(message, what) {
    const r = await this.request(message);
    if (!r.ok) throw new Error(t('spike.refused', { what }));
    return r;
  }

  // ---- contract: always ----

  async getDeviceInfo() {
    const r = await this.request(REQ.getName()).catch(() => null);
    return { name: r?.name || this.transport.name };
  }

  async getFirmwareVersion() {
    return this.info?.firmware ?? null;
  }

  /** Nothing runs a motor except a program: stopping it stops the motors. */
  async stopAllMotors() {
    if (this.programRunning) await this.stopHubProgram();
  }

  // ---- batteryPct ----

  async getBatteryPct() {
    return this.telemetry.battery;
  }

  // ---- rename ----

  async setBrickName(name) {
    await this._ok(REQ.setName(name), t('spike.whatName'));
  }

  // ---- sensors (telemetry) ----

  /** What the last telemetry says about a port (0 = A): { kind, … } or null. */
  device(port) {
    return this.telemetry.ports[port] ?? null;
  }

  async detectSensor(port) {
    if (!this.telemetryOn) return null;
    return SENSORS_FOR_KIND[this.device(port)?.kind] ?? [];
  }

  // ---- hubPrograms ----

  /** Upload a MicroPython program into the hub's last slot and start it. */
  async runPython(code, slot = PROGRAM_SLOT) {
    if (this.programRunning) await this.stopHubProgram().catch(() => {});
    const data = utf8.encode(code);
    await this.request(REQ.clearSlot(slot)).catch(() => {}); // an empty slot says "not acknowledged"
    await this._ok(REQ.startFileUpload(PROGRAM_FILE, slot, crc32(data)), t('spike.whatUpload'));
    // chunks of a multiple of 4 bytes, so the running CRC equals the CRC of the whole file
    const size = Math.max(4, ((this.info?.maxChunk || 256) >> 2) << 2);
    let running = 0;
    for (let i = 0; i < data.length; i += size) {
      const chunk = data.slice(i, i + size);
      running = crc32(chunk, running);
      await this._ok(REQ.transferChunk(running, chunk), t('spike.whatUpload'));
    }
    // running from now on: a short program's "stopped" note may come in the same packet as
    // the answer, and must not be overwritten afterwards
    this.programRunning = true;
    try {
      await this._ok(REQ.programFlow(false, slot), t('spike.whatStart'));
    } catch (e) {
      this.programRunning = false;
      throw e;
    }
    this.slot = slot;
  }

  async stopHubProgram() {
    await this.request(REQ.programFlow(true, this.slot ?? PROGRAM_SLOT));
    this.programRunning = false;
  }

  /** Wait until the hub reports that the program ended (or `signal.aborted`). */
  async waitProgramEnd(signal) {
    while (this.programRunning && !signal?.aborted) await sleep(50);
  }
}
