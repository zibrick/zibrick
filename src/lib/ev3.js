// LEGO MINDSTORMS EV3: direct and system commands (LEGO MINDSTORMS EV3
// Communication Developer Kit and Firmware Developer Kit, bytecodes.h).
//
// Telegram (without the 2-byte length prefix that Bluetooth and USB add):
//   direct:  [counter u16][0x00 reply | 0x80 no reply][globals+locals u16][bytecodes…]
//            reply [counter][0x02 ok | 0x04 error][global variables…]
//   system:  [counter u16][0x01 reply | 0x81 no reply][command][params…]
//            reply [counter][0x03 ok | 0x05 error][command][status][data…]
// Bytecode parameters: LC0 (-31..31 in one byte), LC1/LC2/LC4 (0x81/0x82/0x83 +
// little-endian value), LCS (0x84 + text + 0), GV0 (0x60 | global index).

import { fitShapes, Lcd } from './lcd.js';

const FB = '/dev/fb0';
const FB_COPY = '/tmp/zibrick-screen';
const FB_GZ = '/tmp/zibrick-screen.gz';
// lms2012 button numbers
export const EV3_BUTTON = { up: 1, enter: 2, down: 3, right: 4, left: 5, exit: 6 };

/** The bytes of the EV3 framebuffer → an Lcd 178 × 128 (see Ev3.getScreen). */
export function ev3Screen(data) {
  const lcd = new Lcd(178, 128);
  if (data.length >= 7680) {
    // 3 dots a byte: bits 7–5, 4–2, 1–0
    for (let y = 0; y < 128; y++)
      for (let x = 0; x < 178; x++) {
        const b = data[y * 60 + Math.floor(x / 3)];
        const mask = [0xe0, 0x1c, 0x03][x % 3];
        if (b & mask) lcd.px[y * 178 + x] = 1;
      }
  } else {
    // 1 bit a dot, a row = length / 128 bytes, the leftmost dot in the lowest bit
    const stride = Math.floor(data.length / 128);
    for (let y = 0; y < 128; y++)
      for (let x = 0; x < 178 && x < stride * 8; x++) if (data[y * stride + (x >> 3)] & (1 << (x & 7))) lcd.px[y * 178 + x] = 1;
  }
  return lcd;
}

export const EV3_SCREEN = { w: 178, h: 128 };

export const OP = {
  PROGRAM_STOP: 0x02, PROGRAM_START: 0x03,
  SYSTEM: 0x60, UI_READ: 0x81, UI_BUTTON: 0x83, UI_DRAW: 0x84, SOUND: 0x94, INPUT_DEVICE: 0x99,
  FILE: 0xc0, COM_GET: 0xd3, COM_SET: 0xd4,
  OUTPUT_STOP: 0xa3, OUTPUT_POWER: 0xa4, OUTPUT_START: 0xa6, OUTPUT_TEST: 0xa9,
  OUTPUT_STEP_POWER: 0xac, OUTPUT_CLR_COUNT: 0xb2, OUTPUT_GET_COUNT: 0xb3,
};
export const SUB = {
  // opUI_READ
  GET_VBATT: 1, GET_FW_VERS: 10, GET_LBATT: 18,
  // opSOUND
  BREAK: 0, TONE: 1, PLAY: 2, REPEAT: 3,
  // opUI_BUTTON
  BUTTON_PRESS: 5, BUTTON_RELEASE: 6,
  // opUI_DRAW
  DRAW_UPDATE: 0, DRAW_PIXEL: 2, DRAW_LINE: 3, DRAW_CIRCLE: 4, DRAW_FILLWINDOW: 0x13,
  // opINPUT_DEVICE
  GET_TYPEMODE: 5, READY_SI: 29,
  // opCOM_GET / opCOM_SET
  GET_ID: 12, GET_BRICKNAME: 13, SET_BRICKNAME: 8,
  // opFILE
  LOAD_IMAGE: 8,
};
export const SYS = {
  BEGIN_DOWNLOAD: 0x92, CONTINUE_DOWNLOAD: 0x93, BEGIN_UPLOAD: 0x94, CONTINUE_UPLOAD: 0x95,
  LIST_FILES: 0x99, CONTINUE_LIST_FILES: 0x9a, CREATE_DIR: 0x9b, DELETE_FILE: 0x9c,
};
export const TYPE = { DIRECT: 0x00, DIRECT_NOREPLY: 0x80, SYSTEM: 0x01, DIRECT_OK: 0x02, DIRECT_ERR: 0x04, SYSTEM_OK: 0x03, SYSTEM_ERR: 0x05, SYSTEM_NO_REPLY: 0x81 };
export const STATUS = { SUCCESS: 0, END_OF_FILE: 8 };
const SYSTEM_STATUS = ['success', 'unknown handle', 'handle not ready', 'corrupt file', 'no handles available',
  'no permission', 'illegal path', 'file exists', 'end of file', 'size error', 'unknown error', 'illegal filename', 'illegal connection'];

/** Sensor type numbers reported by opINPUT_DEVICE GET_TYPEMODE. */
export const DEVICE = {
  NXT_TOUCH: 1, NXT_LIGHT: 2, NXT_SOUND: 3, NXT_COLOR: 4, NXT_ULTRASONIC: 5, NXT_TEMPERATURE: 6,
  LARGE_MOTOR: 7, MEDIUM_MOTOR: 8,
  TOUCH: 16, COLOR: 29, ULTRASONIC: 30, GYRO: 32, INFRARED: 33,
  NONE: 126,
};

export const PROJECTS = '/home/root/lms2012/prjs/';
const USER_SLOT = 1;
const CHUNK = 900; // stays below the 1 KB telegram limit of Bluetooth and USB

const enc = new TextEncoder();
const dec = new TextDecoder();

/** A constant in the shortest bytecode form. */
export function lc(v) {
  v = Math.round(v);
  if (v >= -31 && v <= 31) return [v & 0x3f];
  if (v >= -127 && v <= 127) return [0x81, v & 0xff];
  if (v >= -32767 && v <= 32767) return [0x82, v & 0xff, (v >> 8) & 0xff];
  return [0x83, v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >> 24) & 0xff];
}
export const lcs = (s) => [0x84, ...enc.encode(s), 0];
export const gv = (i) => (i < 32 ? [0x60 | i] : [0xe1, i]);

export function directTelegram(counter, ops, globals = 0, reply = true) {
  return Uint8Array.from([
    counter & 0xff, (counter >> 8) & 0xff,
    reply ? TYPE.DIRECT : TYPE.DIRECT_NOREPLY,
    globals & 0xff, (globals >> 8) & 0x03, // no local variables
    ...ops.flat(),
  ]);
}

export function systemTelegram(counter, cmd, params) {
  return Uint8Array.from([counter & 0xff, (counter >> 8) & 0xff, TYPE.SYSTEM, cmd, ...params.flat()]);
}

const u16 = (v) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
const cstr = (s) => [...enc.encode(s), 0];
const readCstr = (bytes) => {
  const end = bytes.indexOf(0);
  return dec.decode(end >= 0 ? bytes.subarray(0, end) : bytes);
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

/** Which of our sensor drivers fit a detected EV3 device type (first = default). */
export const SENSORS_FOR_TYPE = {
  [DEVICE.NXT_TOUCH]: ['touch'],
  [DEVICE.TOUCH]: ['touch'],
  [DEVICE.NXT_LIGHT]: ['lightActive', 'lightAmbient'],
  [DEVICE.NXT_SOUND]: ['soundDb'],
  [DEVICE.NXT_COLOR]: ['colorFull', 'lightActive', 'lightAmbient'],
  [DEVICE.COLOR]: ['colorFull', 'lightActive', 'lightAmbient'],
  [DEVICE.NXT_ULTRASONIC]: ['ultrasonic'],
  [DEVICE.ULTRASONIC]: ['ultrasonic'],
  [DEVICE.GYRO]: ['gyro', 'gyroRate'],
  [DEVICE.INFRARED]: ['infrared', 'irBeacon', 'irRemote'],
};

/** Parse the LIST_FILES text: "dir/" lines and "<md5> <size hex> <name>" lines. */
export function parseFileList(text) {
  const dirs = [];
  const files = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    if (line.endsWith('/')) {
      const d = line.slice(0, -1);
      if (d !== '.' && d !== '..') dirs.push(d);
      continue;
    }
    const m = /^([0-9A-Fa-f]{32}) ([0-9A-Fa-f]{8}) (.+)$/.exec(line);
    if (m) files.push({ name: m[3], size: parseInt(m[2], 16) });
  }
  return { dirs, files };
}

const globToRe = (pattern) => new RegExp('^' + pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');

/** Web HID link to an EV3 on USB: 1024-byte reports, the telegram behind a 2-byte length. */
export class Ev3HidTransport {
  constructor() {
    this.onmessage = null;
    this.ondisconnect = null;
    this.device = null;
  }

  static isSupported() {
    return typeof navigator !== 'undefined' && 'hid' in navigator;
  }

  get label() {
    return 'USB (WebHID)';
  }

  async open() {
    const [device] = await navigator.hid.requestDevice({ filters: [{ vendorId: 0x0694, productId: 0x0005 }] });
    if (!device) throw new DOMException('No device selected', 'NotFoundError');
    this.device = device;
    if (!device.opened) await device.open();
    // the same HIDDevice comes back on the next connect: the listener goes away in close()
    this._onReport = (e) => {
      const v = e.data;
      if (v.byteLength < 2) return;
      const len = v.getUint16(0, true);
      if (len > v.byteLength - 2) return; // a garbled length
      this.onmessage?.(new Uint8Array(v.buffer, v.byteOffset + 2, len).slice());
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

  async send(telegram) {
    const report = new Uint8Array(1024);
    report.set(u16(telegram.length));
    report.set(telegram, 2);
    await this.device.sendReport(0, report);
  }

  async close() {
    navigator.hid?.removeEventListener('disconnect', this._onGone);
    this.device?.removeEventListener('inputreport', this._onReport);
    await this.device?.close().catch(() => {});
  }
}

/** EV3 client (client contract: lib/bricks/registry.js). */
export class Ev3 {
  constructor(transport) {
    this.t = transport;
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.pending = new Map(); // counter → { resolve, reject, timer }
    this.counter = 0;
    this.power = [0, 0, 0, 0];
    this.traffic = []; // last telegrams both ways, for the packet log (beta)
    this._chain = Promise.resolve();
    transport.onmessage = (m) => this._onMessage(m);
    transport.ondisconnect = () => {
      this._cleanup();
      this.ondisconnect?.();
    };
  }

  async connect() {
    await this.t.open();
  }

  async disconnect() {
    try {
      await this.stopAllMotors();
    } catch {}
    this._cleanup();
    await this.t.close();
  }

  _cleanup() {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('Disconnected'));
    }
    this.pending.clear();
  }

  _next() {
    this.counter = (this.counter + 1) & 0xffff;
    return this.counter;
  }

  _log(dir, bytes) {
    const hex = Array.from(bytes.subarray(0, 48), (b) => b.toString(16).padStart(2, '0')).join(' ');
    this.traffic.push({ dir, hex: bytes.length > 48 ? `${hex} … (${bytes.length})` : hex, at: Date.now() });
    if (this.traffic.length > 200) this.traffic.splice(0, this.traffic.length - 200);
  }

  _write(telegram) {
    const p = this._chain.then(() => {
      this._log('tx', telegram);
      return this.t.send(telegram);
    });
    this._chain = p.catch(() => {});
    return p;
  }

  _request(telegram, timeoutMs = 3000) {
    const id = telegram[0] | (telegram[1] << 8);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('EV3: no reply'));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this._write(telegram).catch((e) => {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(e);
      });
    });
  }

  _onMessage(m) {
    this._log('rx', m);
    const id = m[0] | (m[1] << 8);
    const p = this.pending.get(id);
    if (!p) return this.onunsolicited?.(m);
    this.pending.delete(id);
    clearTimeout(p.timer);
    p.resolve(m);
  }

  /** Run bytecodes; returns the global variables (DataView) when a reply is wanted. */
  async direct(ops, globals = 0) {
    const reply = await this._request(directTelegram(this._next(), ops, globals, true));
    if (reply[2] !== TYPE.DIRECT_OK) throw new Error('EV3: command failed');
    return new DataView(reply.buffer, reply.byteOffset + 3, reply.length - 3);
  }

  /** Fire-and-forget bytecodes (motors, sound): no round trip while driving. */
  directNoReply(ops) {
    return this._write(directTelegram(this._next(), ops, 0, false));
  }

  async system(cmd, params, okStatuses = [STATUS.SUCCESS]) {
    const reply = await this._request(systemTelegram(this._next(), cmd, params), 5000);
    const status = reply[4];
    if ((reply[2] !== TYPE.SYSTEM_OK && reply[2] !== TYPE.SYSTEM_ERR) || reply[3] !== cmd) throw new Error('EV3: bad reply');
    if (!okStatuses.includes(status)) throw new Error(`EV3: ${SYSTEM_STATUS[status] ?? 'error ' + status}`);
    return { status, data: reply.subarray(5) };
  }

  // ---- motors (ports A–D = 0–3) ----

  setMotor(port, power, degrees = 0) {
    const nos = 1 << port;
    const p = clamp(power, -100, 100);
    this.power[port] = p;
    if (degrees && p) {
      return this.directNoReply([OP.OUTPUT_STEP_POWER, lc(0), lc(nos), lc(p), lc(0), lc(Math.abs(degrees)), lc(0), lc(1)]);
    }
    if (!p) return this.directNoReply([OP.OUTPUT_STOP, lc(0), lc(nos), lc(1)]);
    return this.directNoReply([OP.OUTPUT_POWER, lc(0), lc(nos), lc(p), OP.OUTPUT_START, lc(0), lc(nos)]);
  }

  stopAllMotors() {
    this.power.fill(0);
    return this.directNoReply([OP.OUTPUT_STOP, lc(0), lc(15), lc(1)]);
  }

  async getOutputState(port) {
    const v = await this.direct([OP.OUTPUT_GET_COUNT, lc(0), lc(port), gv(0), OP.OUTPUT_TEST, lc(0), lc(1 << port), gv(4)], 5);
    const count = v.getInt32(0, true);
    return { power: this.power[port], runState: v.getUint8(4) ? 0x20 : 0, rotationCount: count, tachoCount: count, tachoLimit: 0 };
  }

  resetMotorPosition(port) {
    return this.direct([OP.OUTPUT_CLR_COUNT, lc(0), lc(1 << port)]);
  }

  // ---- sound, battery, info ----

  playTone(hz, ms) {
    return this.directNoReply([OP.SOUND, lc(SUB.TONE), lc(50), lc(clamp(hz, 250, 10000)), lc(clamp(ms, 1, 10000))]);
  }

  stopSound() {
    return this.directNoReply([OP.SOUND, lc(SUB.BREAK)]);
  }

  /** Play a .rsf file of a project ("Project/name.rsf" or "name.rsf" in Zibrick/). lms2012 takes the path without the extension. */
  playSoundFile(name, loop = false) {
    const path = this._path(name).replace(/\.rsf$/i, '');
    return this.directNoReply([OP.SOUND, lc(loop ? SUB.REPEAT : SUB.PLAY), lc(100), lcs(path)]);
  }

  /** Draw on the 178 × 128 screen while a program runs in the app: shapes in logical dots (lib/lcd.js). */
  drawShapes(shapes, clear = false) {
    const ops = clear ? [OP.UI_DRAW, lc(SUB.DRAW_FILLWINDOW), lc(0), lc(0), lc(0)] : [];
    for (const s of fitShapes(shapes, EV3_SCREEN.w, EV3_SCREEN.h)) {
      if (s.kind === 'line') ops.push(OP.UI_DRAW, lc(SUB.DRAW_LINE), lc(1), lc(s.x1), lc(s.y1), lc(s.x2), lc(s.y2));
      else if (s.kind === 'circle') ops.push(OP.UI_DRAW, lc(SUB.DRAW_CIRCLE), lc(1), lc(s.x), lc(s.y), lc(s.r));
      else ops.push(OP.UI_DRAW, lc(SUB.DRAW_PIXEL), lc(1), lc(s.x), lc(s.y));
    }
    ops.push(OP.UI_DRAW, lc(SUB.DRAW_UPDATE));
    return this.directNoReply(ops.flat());
  }

  async getBatteryMv() {
    const v = await this.direct([OP.UI_READ, lc(SUB.GET_VBATT), gv(0)], 4);
    return Math.round(v.getFloat32(0, true) * 1000);
  }

  async getFirmwareVersion() {
    const v = await this.direct([OP.UI_READ, lc(SUB.GET_FW_VERS), lc(16), gv(0)], 16);
    return { firmware: readCstr(new Uint8Array(v.buffer, v.byteOffset, 16)) };
  }

  async getDeviceInfo() {
    const v = await this.direct([OP.COM_GET, lc(SUB.GET_BRICKNAME), lc(16), gv(0)], 16);
    const name = readCstr(new Uint8Array(v.buffer, v.byteOffset, 16));
    let btAddress = null;
    try {
      const a = await this.direct([OP.COM_GET, lc(SUB.GET_ID), lc(2), lc(16), gv(0)], 16);
      const hex = readCstr(new Uint8Array(a.buffer, a.byteOffset, 16));
      if (/^[0-9a-f]{12}$/i.test(hex)) btAddress = hex.toUpperCase().match(/../g).join(':');
    } catch {}
    return { name, btAddress };
  }

  setBrickName(name) {
    return this.direct([OP.COM_SET, lc(SUB.SET_BRICKNAME), lcs(String(name).slice(0, 12))]);
  }

  // ---- sensors (ports 1–4 = 0–3; EV3 detects what is plugged in) ----

  /** Read one value in SI units, keeping the detected sensor type, in the given mode. */
  async readSi(port, mode) {
    return (await this.readSiValues(port, mode, 1))[0];
  }

  /** `count` values of a sensor mode in SI units (the IR sensor's seek mode gives 8). */
  async readSiValues(port, mode, count) {
    const outs = Array.from({ length: count }, (_, i) => gv(i * 4));
    const v = await this.direct([OP.INPUT_DEVICE, lc(SUB.READY_SI), lc(0), lc(port), lc(0), lc(mode), lc(count), ...outs], 4 * count);
    return Array.from({ length: count }, (_, i) => v.getFloat32(i * 4, true));
  }

  async getTypeMode(port) {
    const v = await this.direct([OP.INPUT_DEVICE, lc(SUB.GET_TYPEMODE), lc(0), lc(port), gv(0), gv(1)], 2);
    return { type: v.getUint8(0), mode: v.getUint8(1) };
  }

  /** Sensor driver ids that fit what is plugged into a port ([] = nothing / unknown). */
  async detectSensor(port) {
    const { type } = await this.getTypeMode(port);
    return SENSORS_FOR_TYPE[type] ?? [];
  }

  // ---- files: projects in /home/root/lms2012/prjs/<project>/<file> ----

  _path(name) {
    // the folder on the EV3 keeps its first spelling: files already uploaded stay where they are
    return PROJECTS + (name.includes('/') ? name : 'Zibrick/' + name);
  }

  async _list(path) {
    const first = await this.system(SYS.LIST_FILES, [u16(CHUNK), cstr(path)], [STATUS.SUCCESS, STATUS.END_OF_FILE]);
    const size = new DataView(first.data.buffer, first.data.byteOffset).getUint32(0, true);
    const handle = first.data[4];
    const parts = [first.data.subarray(5)];
    let got = parts[0].length;
    while (got < size) {
      const next = await this.system(SYS.CONTINUE_LIST_FILES, [handle, u16(chunkSize)], [STATUS.SUCCESS, STATUS.END_OF_FILE]);
      const chunk = next.data.subarray(1);
      if (!chunk.length) break;
      parts.push(chunk);
      got += chunk.length;
    }
    return parseFileList(parts.map((p) => dec.decode(p)).join(''));
  }

  /** Files of all projects as "Project/file.ext". */
  async listFiles(pattern = '*.*') {
    const re = globToRe(pattern);
    const { dirs } = await this._list(PROJECTS);
    const out = [];
    for (const d of dirs) {
      const { files } = await this._list(PROJECTS + d + '/');
      for (const f of files) if (re.test(f.name)) out.push({ name: `${d}/${f.name}`, size: f.size });
    }
    return out;
  }

  async uploadFile(name, data, onProgress) {
    const path = this._path(name);
    await this.system(SYS.CREATE_DIR, [cstr(path.slice(0, path.lastIndexOf('/')))], [STATUS.SUCCESS, 7 /* exists */]).catch(() => {});
    const begin = await this.system(SYS.BEGIN_DOWNLOAD, [u32(data.length), cstr(path)]);
    const handle = begin.data[0];
    for (let off = 0; off < data.length; off += CHUNK) {
      const chunk = data.subarray(off, off + CHUNK);
      await this.system(SYS.CONTINUE_DOWNLOAD, [handle, ...chunk], [STATUS.SUCCESS, STATUS.END_OF_FILE]);
      onProgress?.(Math.min(1, (off + chunk.length) / data.length));
    }
  }

  downloadFile(name, onProgress) {
    return this._upload(this._path(name), onProgress);
  }

  // ---- the screen and the buttons (feature 'screen') ----
  // The firmware has no command that reads the screen. Linux keeps it in /dev/fb0: try to fetch
  // that file like any other; if the firmware won't give it (outside its folders, or size 0),
  // copy it to /tmp with opSYSTEM first. Which way worked is remembered. Format by its size:
  // 7680 bytes = 60 bytes a row, 3 dots a byte (lms2012's LCD buffer), 3072 = 24 bytes a row,
  // 1 bit a dot. Not tried on a brick yet: screenInfo tells what came.

  async getScreen() {
    if (!this._screenWay) return this._pickScreenWay();
    let data = null;
    if (this._screenWay === 'gzip') data = await this._screenGzip().catch(() => null);
    if (!data && this._screenWay !== 'copy') {
      data = await this._upload(FB).catch(() => null);
      if (data?.length >= 3072) this._screenWay = 'direct';
      else data = null;
    }
    if (!data) {
      await this.direct([OP.SYSTEM, lcs(`cp ${FB} ${FB_COPY}`), gv(0)], 4);
      data = await this._upload(FB_COPY);
      this._screenWay = 'copy';
    }
    this.screenInfo = { way: this._screenWay, bytes: this._screenWay === 'gzip' ? this._gzBytes : data.length };
    return ev3Screen(data);
  }

  // First frame: try the screen packed by gzip on the brick (a few hundred bytes instead of 7680:
  // one piece over Bluetooth instead of nine) and the plain file; keep whichever came faster.
  async _pickScreenWay() {
    let t = performance.now();
    const packed = await this._screenGzip().catch(() => null);
    const gzipMs = performance.now() - t;
    t = performance.now();
    this._screenWay = 'direct';
    const screen = await this.getScreen();
    const plainMs = performance.now() - t;
    if (packed && (this._screenWay !== 'direct' || gzipMs < plainMs)) {
      this._screenWay = 'gzip';
      this.screenInfo = { way: 'gzip', bytes: this._gzBytes };
      return ev3Screen(packed);
    }
    return screen;
  }

  async _screenGzip() {
    await this.direct([OP.SYSTEM, lcs(`gzip -c ${FB} > ${FB_GZ}`), gv(0)], 4);
    // the packed screen is often just over 900 bytes: ask for up to 1000 (the reply is then 1012,
    // still inside the 1024-byte telegram) so it comes in one piece; if the brick refuses, 900
    let raw;
    try {
      raw = await this._upload(FB_GZ, null, this._bigChunk === false ? CHUNK : 1000);
    } catch (e) {
      if (this._bigChunk !== undefined) throw e;
      this._bigChunk = false;
      raw = await this._upload(FB_GZ);
    }
    this._bigChunk ??= true;
    if (raw[0] !== 0x1f || raw[1] !== 0x8b) throw new Error('EV3: no gzip');
    this._gzBytes = raw.length;
    const out = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    if (out.length < 3072) throw new Error('EV3: short screen');
    return out;
  }


  /** Reboot into firmware update mode (system command 0xA0, no reply): the link goes away. */
  async enterFirmwareUpdate() {
    await this._write(Uint8Array.from([...u16(this._next()), TYPE.SYSTEM_NO_REPLY, 0xa0]));
  }

  /** Press a button: 'up' | 'down' | 'left' | 'right' | 'enter' | 'exit'. */
  async pressButton(name) {
    const b = EV3_BUTTON[name];
    if (!b) return;
    await this.directNoReply([OP.UI_BUTTON, lc(SUB.BUTTON_PRESS), lc(b)]);
    await new Promise((r) => setTimeout(r, 120));
    await this.directNoReply([OP.UI_BUTTON, lc(SUB.BUTTON_RELEASE), lc(b)]);
  }

  async _upload(path, onProgress, chunkSize = CHUNK) {
    const first = await this.system(SYS.BEGIN_UPLOAD, [u16(chunkSize), cstr(path)], [STATUS.SUCCESS, STATUS.END_OF_FILE]);
    const size = new DataView(first.data.buffer, first.data.byteOffset).getUint32(0, true);
    const handle = first.data[4];
    const out = new Uint8Array(size);
    let got = 0;
    const take = (bytes) => {
      out.set(bytes.subarray(0, size - got), got);
      got += Math.min(bytes.length, size - got);
      onProgress?.(size ? got / size : 1);
    };
    take(first.data.subarray(5));
    while (got < size) {
      const next = await this.system(SYS.CONTINUE_UPLOAD, [handle, u16(CHUNK)], [STATUS.SUCCESS, STATUS.END_OF_FILE]);
      const chunk = next.data.subarray(1);
      if (!chunk.length) break;
      take(chunk);
    }
    return out;
  }

  deleteFile(name) {
    return this.system(SYS.DELETE_FILE, [cstr(this._path(name))]);
  }

  // ---- programs (.rbf) ----

  startProgram(name) {
    return this.direct(
      [OP.FILE, lc(SUB.LOAD_IMAGE), lc(USER_SLOT), lcs(this._path(name)), gv(0), gv(4),
        OP.PROGRAM_START, lc(USER_SLOT), gv(0), gv(4), lc(0)],
      8,
    );
  }

  stopProgram() {
    return this.direct([OP.PROGRAM_STOP, lc(USER_SLOT)]);
  }

  /** The EV3 doesn't report the running program's name over direct commands. */
  async getCurrentProgramName() {
    return null;
  }
}
