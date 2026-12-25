// EV3 firmware update over USB (WebHID). The facts come from ev3duder (GPL, read for the protocol
// only; no code taken) and lms2012's c_com.h:
// - update mode: the brick shows "Updating…" and is a HID device 0694:0006. Get there from a
//   running brick with the system command 0xA0 (no reply, Ev3.enterFirmwareUpdate) or with the
//   buttons (off, hold Right, press Enter).
// - a report is the usual EV3 telegram behind its 2-byte length: counter u16, type 0x01 (reply
//   wanted), command, parameters; the reply: counter, type 0x03 ok / 0x05 error, command, status.
// - commands: 0xF3 erase the flash (~108 s), 0xF1 start a download (address u32, length u32),
//   0xF2 data (up to 1018 bytes: the telegram is then 1022, 1024 with its length), 0xF5 CRC-32 of
//   a range (address, length; ~17 s), 0xF4 start the firmware, 0xF6 versions (hardware, EEPROM
//   u32 ×10). ev3duder writes 16 384 000 bytes from address 0, the image padded with zeros, and
//   compares the brick's CRC-32 (the zlib one) with its own.

export const EV3_FW_VENDOR = 0x0694;
export const EV3_FW_PRODUCT = 0x0006;
export const EV3_FLASH_SIZE = 16 * 1000 * 1024;
const CHUNK = 1018;
const CMD = { DOWNLOAD: 0xf1, DATA: 0xf2, ERASE: 0xf3, START_APP: 0xf4, CRC32: 0xf5, VERSION: 0xf6 };
const TYPE_REPLY = 0x01;
const OK = 0x03;
const ERROR = 0x05;

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** zlib's CRC-32; pass the last result as `crc` to go on over more bytes. */
export function crc32(bytes, crc = 0) {
  let c = (crc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const u32 = (v) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];

/** A firmware image the brick can take: not empty, not bigger than its flash. */
export const isEv3Image = (bytes) => bytes.length >= 1024 * 1024 && bytes.length <= EV3_FLASH_SIZE;

export class Ev3Bootloader {
  /** device: a HIDDevice (or a test double with open, sendReport, add/removeEventListener). */
  constructor(device) {
    this.device = device;
    this.counter = 0;
    this.waiting = null;
  }

  static isSupported() {
    return typeof navigator !== 'undefined' && 'hid' in navigator;
  }

  /** Ask for the brick in update mode (needs a click). */
  static async request() {
    const [device] = await navigator.hid.requestDevice({ filters: [{ vendorId: EV3_FW_VENDOR, productId: EV3_FW_PRODUCT }] });
    if (!device) throw new DOMException('No device selected', 'NotFoundError');
    return new Ev3Bootloader(device);
  }

  async open() {
    if (!this.device.opened) await this.device.open();
    this._onReport = (e) => {
      const v = e.data;
      if (v.byteLength < 2) return;
      const len = v.getUint16(0, true);
      if (len < 5 || len > v.byteLength - 2) return;
      const msg = new Uint8Array(v.buffer, v.byteOffset + 2, len).slice();
      const w = this.waiting;
      if (!w || (msg[0] | (msg[1] << 8)) !== w.counter) return;
      // a USB 3 port may echo the request back (ev3duder): wait for the real answer then
      if (msg[2] === TYPE_REPLY) return;
      this.waiting = null;
      clearTimeout(w.timer);
      if (msg[2] !== OK && msg[2] !== ERROR) w.reject(new Error(`EV3: bad reply 0x${msg[2].toString(16)}`));
      else if (msg[2] === ERROR || msg[4] !== 0) w.reject(new Error(`EV3: command 0x${w.cmd.toString(16)} failed, status ${msg[4]}`));
      else w.resolve(msg.subarray(5));
    };
    this.device.addEventListener('inputreport', this._onReport);
  }

  async close() {
    this.device.removeEventListener?.('inputreport', this._onReport);
    await this.device.close?.().catch(() => {});
  }

  /** One command, its reply's data (after the status byte). */
  async command(cmd, params = [], timeoutMs = 5000) {
    const counter = (this.counter = (this.counter + 1) & 0xffff);
    const telegram = [counter & 0xff, counter >> 8, TYPE_REPLY, cmd, ...params];
    const report = new Uint8Array(1024);
    report[0] = telegram.length & 0xff;
    report[1] = telegram.length >> 8;
    report.set(telegram, 2);
    const reply = new Promise((resolve, reject) => {
      this.waiting = { counter, cmd, resolve, reject, timer: setTimeout(() => {
        this.waiting = null;
        reject(new Error(`EV3: no reply to 0x${cmd.toString(16)}`));
      }, timeoutMs) };
    });
    await this.device.sendReport(0, report);
    return reply;
  }

  async version() {
    const d = await this.command(CMD.VERSION);
    const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
    return { hardware: v.getUint32(0, true) / 10, eeprom: v.getUint32(4, true) / 10 };
  }

  /**
   * Erase, write `image` padded with zeros to `size`, compare the CRC, start the firmware.
   * onprogress({ stage: 'erase' | 'write' | 'verify' | 'start', done, total }).
   */
  async flash(image, onprogress, size = EV3_FLASH_SIZE) {
    if (image.length > size) throw new Error('EV3: the image is bigger than the flash');
    const data = new Uint8Array(size);
    data.set(image);
    onprogress?.({ stage: 'erase', done: 0, total: 1 });
    await this.command(CMD.ERASE, [], 300000);
    await this.command(CMD.DOWNLOAD, [...u32(0), ...u32(size)], 30000);
    let crc = 0;
    for (let off = 0; off < size; off += CHUNK) {
      const part = data.subarray(off, Math.min(off + CHUNK, size));
      await this.command(CMD.DATA, part, 10000);
      crc = crc32(part, crc);
      onprogress?.({ stage: 'write', done: off + part.length, total: size });
    }
    onprogress?.({ stage: 'verify', done: 0, total: 1 });
    const d = await this.command(CMD.CRC32, [...u32(0), ...u32(size)], 120000);
    const theirs = new DataView(d.buffer, d.byteOffset, d.byteLength).getUint32(0, true);
    if (theirs !== crc) throw new Error(`EV3: checksums differ (brick ${theirs.toString(16)}, file ${crc.toString(16)})`);
    onprogress?.({ stage: 'start', done: 1, total: 1 });
    // the brick restarts: its reply may not come
    await this.command(CMD.START_APP, [], 3000).catch(() => {});
  }
}
