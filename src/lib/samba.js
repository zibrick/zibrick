// NXT firmware update over USB.
//
// In firmware update mode (reset button held 4+ s, or the BOOT system command over USB)
// the NXT's AT91SAM7S256 runs the SAM-BA boot monitor from ROM: USB device 03eb:6124,
// a CDC serial port with a text protocol (Atmel SAM-BA user guide):
//   N#                    normal (binary) mode, answers "\n\r"
//   W<addr>,<value>#      write a 32-bit word         w<addr>,4#  read one (4 bytes, little-endian)
//   S<addr>,<len>#<data>  write bytes to RAM          R<addr>,<len>#  read bytes
//   G<addr>#              call code at addr (returns to the monitor with bx lr)
// Addresses and values are 8 hex digits.
//
// Flash (AT91SAM7S datasheet, Embedded Flash Controller): 256 KB at 0x00100000, 1024 pages
// of 256 bytes, 16 lock regions of 64 pages. MC_FMR 0xFFFFFF60, MC_FCR 0xFFFFFF64
// (key 0x5A << 24 | page << 8 | command; 1 = write page, 4 = clear lock bit),
// MC_FSR 0xFFFFFF68 (bit 0 = ready). A page is written by filling its latch buffer with
// 32-bit stores to the page's flash addresses, then the write command (erase included).
// The stores come from a small routine run from RAM (FLASH_ROUTINE below, our own code).
//
// The firmware image is flashed whole from 0x00100000 (the brick's files are erased with it),
// read back to check, then started.

export const SAMBA_VENDOR_ID = 0x03eb;
export const SAMBA_PRODUCT_ID = 0x6124;

const FLASH_BASE = 0x00100000;
export const FLASH_SIZE = 256 * 1024;
const PAGE = 256;
const MC_FMR = 0xffffff60;
const MC_FCR = 0xffffff64;
const MC_FSR = 0xffffff68;
const PMC_MCKR = 0xfffffc30; // master clock register
// Facts checked against libnxt (David Anderson, the fwflash tool that works with the NXT):
// the clock goes to PLL/2 (MCKR = 7); a lock bit is cleared with FMR 0x00050100, then
// FMR 0x00340100 (FMCN 0x34, 1 wait state) is the timing for page writes at that clock.
const FMR_UNLOCK = 0x00050100;
const FMR_WRITE = 0x00340100;
const ROUTINE_ADDR = 0x00202000;
const BUFFER_ADDR = 0x00202100; // page data for the routine
const PAGENUM_ADDR = 0x00202300; // page number for the routine

/**
 * Writes one flash page from RAM, ARM mode, called with G202000#.
 *   wait for MC_FSR bit 0; r0 = page = [0x202300]; copy 64 words 0x202100 → 0x100000 + page*256;
 *   MC_FCR = 0x5A000001 | page << 8; wait for MC_FSR bit 0; return.
 * First it moves the stack to the top of RAM, and leaves it there (as libnxt's routine does): the
 * monitor's own stack sits near 0x202100, where the page data lands, and on a real NXT (2026-12-18)
 * page 42 of the firmware overwrote it and the monitor never came back. Every register it touches
 * is saved on that stack and restored. tests/samba.test.js runs it on an ARM model.
 */
export const FLASH_ROUTINE = new Uint8Array(new Uint32Array([
  0xe3a0d821, // -- mov sp, #0x210000       ; stack at the top of RAM, away from the page buffer
  0xe92d001f, // 00 stmfd sp!, {r0-r4}
  0xe3e020ff, // 04 mvn r2, #0xff           ; 0xFFFFFF00
  0xe5923068, // 08 ldr r3, [r2, #0x68]     ; MC_FSR
  0xe3130001, // 0c tst r3, #1
  0x0afffffc, // 10 beq 08
  0xe59f0044, // 14 ldr r0, [pc, #0x44]     ; =0x202300
  0xe5900000, // 18 ldr r0, [r0]            ; page number
  0xe59f1040, // 1c ldr r1, [pc, #0x40]     ; =0x202100
  0xe3a02601, // 20 mov r2, #0x100000
  0xe0822400, // 24 add r2, r2, r0, lsl #8  ; page address
  0xe3a03040, // 28 mov r3, #64             ; words per page
  0xe4914004, // 2c ldr r4, [r1], #4
  0xe4824004, // 30 str r4, [r2], #4
  0xe2533001, // 34 subs r3, r3, #1
  0x1afffffb, // 38 bne 2c
  0xe59f1024, // 3c ldr r1, [pc, #0x24]     ; =0x5A000001
  0xe1811400, // 40 orr r1, r1, r0, lsl #8
  0xe3e020ff, // 44 mvn r2, #0xff
  0xe5821064, // 48 str r1, [r2, #0x64]     ; MC_FCR: write page
  0xe5923068, // 4c ldr r3, [r2, #0x68]     ; MC_FSR
  0xe3130001, // 50 tst r3, #1
  0x0afffffc, // 54 beq 4c
  0xe8bd001f, // 58 ldmfd sp!, {r0-r4}
  0xe12fff1e, // 5c bx lr
  PAGENUM_ADDR, // 60
  BUFFER_ADDR, // 64
  0x5a000001, // 68
]).buffer);

const hex8 = (n) => (n >>> 0).toString(16).toUpperCase().padStart(8, '0');
const ascii = (s) => new TextEncoder().encode(s);

/** Does this look like an NXT firmware image (.rfw / .bin): ARM vectors, fits the flash? */
export function isFirmwareImage(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 1024 || bytes.length > FLASH_SIZE) return false;
  const w = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
  // reset vector: ldr pc, [pc, #x] or b x
  return (w & 0xfffff000) >>> 0 === 0xe59ff000 || (w & 0xff000000) >>> 0 === 0xea000000;
}

function withTimeout(promise, ms, message = 'SAM-BA: not accepting data') {
  let t;
  return Promise.race([
    promise,
    new Promise((_, reject) => { t = setTimeout(() => reject(new Error(message)), ms); }),
  ]).finally(() => clearTimeout(t));
}

/** Buffered reader on top of chunks pushed by a transport. */
class Inbox {
  constructor() {
    this.buf = new Uint8Array(0);
    this.waiter = null;
    this.error = null;
  }

  push(chunk) {
    const b = new Uint8Array(this.buf.length + chunk.length);
    b.set(this.buf);
    b.set(chunk, this.buf.length);
    this.buf = b;
    this.waiter?.();
  }

  fail(e) {
    this.error = e;
    this.waiter?.();
  }

  async read(n, timeout = 3000) {
    const deadline = Date.now() + timeout;
    while (this.buf.length < n) {
      if (this.error) throw this.error;
      const left = deadline - Date.now();
      if (left <= 0) throw new Error('SAM-BA: no answer');
      await new Promise((resolve) => {
        const t = setTimeout(resolve, left);
        this.waiter = () => { clearTimeout(t); resolve(); };
      });
      this.waiter = null;
    }
    const out = this.buf.slice(0, n);
    this.buf = this.buf.slice(n);
    return out;
  }

  clear() {
    this.buf = new Uint8Array(0);
  }
}

/**
 * WebUSB link to the boot monitor (Android, Linux, macOS; Windows binds it to its serial driver).
 * Reads only when an answer is due, like libnxt: no IN transfer waits in the background.
 */
export class SambaUsb {
  static isSupported() {
    return typeof navigator !== 'undefined' && 'usb' in navigator;
  }

  constructor() {
    this.device = null;
    this.pending = null;
    this.rest = new Uint8Array(0); // bytes that came beyond the last answer
  }

  async open() {
    this.device = await navigator.usb.requestDevice({
      filters: [{ vendorId: SAMBA_VENDOR_ID, productId: SAMBA_PRODUCT_ID }],
    });
    await this.device.open();
    // always, as libnxt does: a fresh configuration resets the monitor's USB endpoints
    await this.device.selectConfiguration(1);
    // the CDC data interface: the one with bulk endpoints
    for (const itf of this.device.configuration.interfaces) {
      const eps = itf.alternate.endpoints.filter((e) => e.type === 'bulk');
      const out = eps.find((e) => e.direction === 'out');
      const inn = eps.find((e) => e.direction === 'in');
      if (out && inn) {
        await this.device.claimInterface(itf.interfaceNumber);
        this.itf = itf.interfaceNumber;
        this.epOut = out.endpointNumber;
        this.epIn = inn.endpointNumber;
        this.packet = inn.packetSize || 64;
        break;
      }
    }
    if (this.itf == null) throw new Error('SAM-BA: no data interface');
  }

  write(bytes) {
    // a monitor that stopped reading NAKs forever: fail instead of waiting with the bar frozen
    return withTimeout(this.device.transferOut(this.epOut, bytes), 3000);
  }

  async read(n, timeout = 3000) {
    let buf = this.rest;
    const deadline = Date.now() + timeout;
    while (buf.length < n) {
      const left = deadline - Date.now();
      if (left <= 0) throw new Error('SAM-BA: no answer');
      // a read that timed out stays pending in the browser: reuse it, so its data is not lost
      this.pending ??= this.device.transferIn(this.epIn, Math.max(this.packet, n - buf.length)).finally(() => (this.pending = null));
      let r;
      try {
        r = await withTimeout(this.pending, left, 'SAM-BA: no answer');
      } catch (e) {
        this.rest = buf;
        throw e;
      }
      if (r.data?.byteLength) {
        const b = new Uint8Array(buf.length + r.data.byteLength);
        b.set(buf);
        b.set(new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength), buf.length);
        buf = b;
      }
    }
    this.rest = buf.slice(n);
    return buf.slice(0, n);
  }

  clear() {
    this.rest = new Uint8Array(0);
  }

  async close() {
    const d = this.device;
    this.device = null;
    try { await d?.releaseInterface(this.itf); } catch {}
    try { await d?.close(); } catch {}
  }
}

/** Web Serial link to the boot monitor (computers: it is a USB serial port, COM / ttyACM / cu.usbmodem). */
export class SambaSerial {
  static isSupported() {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  constructor() {
    this.inbox = new Inbox();
    this.port = null;
  }

  async open() {
    this.port = await navigator.serial.requestPort({
      filters: [{ usbVendorId: SAMBA_VENDOR_ID, usbProductId: SAMBA_PRODUCT_ID }],
    });
    await this.port.open({ baudRate: 115200 });
    // some USB serial devices answer only once the host says it is there (DTR)
    try { await this.port.setSignals({ dataTerminalReady: true, requestToSend: true }); } catch {}
    this.writer = this.port.writable.getWriter();
    this._readLoop();
  }

  async _readLoop() {
    try {
      this.reader = this.port.readable.getReader();
      for (;;) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value?.length) this.inbox.push(value);
      }
    } catch (e) {
      this.inbox.fail(e);
    }
  }

  write(bytes) {
    return withTimeout(this.writer.write(bytes), 3000);
  }

  read(n, timeout) {
    return this.inbox.read(n, timeout);
  }

  async close() {
    const p = this.port;
    this.port = null;
    try { await this.reader?.cancel(); } catch {}
    try { this.reader?.releaseLock(); } catch {}
    try { this.writer?.releaseLock(); } catch {}
    try { await p?.close(); } catch {}
  }
}

/** The SAM-BA commands over a link with write(bytes) and read(n, timeout). */
export class Samba {
  constructor(link) {
    this.link = link;
  }

  /** Switch to binary mode; a few tries, the monitor may still be starting. */
  async hello(tries = 3) {
    let last = null;
    for (let i = 0; i < tries; i++) {
      this.link.inbox?.clear();
      this.link.clear?.();
      await this.link.write(ascii('N#'));
      try {
        const r = await this.link.read(2, 1500);
        if (r[0] === 0x0a && r[1] === 0x0d) return;
        last = new Error(`SAM-BA: unexpected answer ${Array.from(r, (b) => b.toString(16).padStart(2, '0')).join(' ')}`);
      } catch (e) {
        last = e;
      }
    }
    throw last;
  }

  writeWord(addr, value) {
    return this.link.write(ascii(`W${hex8(addr)},${hex8(value)}#`));
  }

  async readWord(addr) {
    await this.link.write(ascii(`w${hex8(addr)},${hex8(4)}#`));
    const r = await this.link.read(4);
    return (r[0] | (r[1] << 8) | (r[2] << 16) | (r[3] << 24)) >>> 0;
  }

  async send(addr, bytes) {
    await this.link.write(ascii(`S${hex8(addr)},${hex8(bytes.length)}#`));
    await this.link.write(bytes);
  }

  /** R answers length bytes, sometimes one more (libnxt reads length + 1): that one is dropped. */
  async receive(addr, length) {
    await this.link.write(ascii(`R${hex8(addr)},${hex8(length)}#`));
    const data = await this.link.read(length, 5000);
    try { await this.link.read(1, 150); } catch { /* no extra byte */ }
    return data;
  }

  go(addr) {
    return this.link.write(ascii(`G${hex8(addr)}#`));
  }

  async flashReady(timeout = 3000) {
    const deadline = Date.now() + timeout;
    while (!((await this.readWord(MC_FSR)) & 1)) {
      if (Date.now() > deadline) throw new Error('SAM-BA: flash is busy');
    }
  }
}

/**
 * Flash a firmware image and start it.
 * onProgress({ stage: 'unlock'|'write'|'verify'|'start', done, total }).
 */
export async function flashFirmware(link, image, onProgress = () => {}) {
  // where it stopped goes into the error: the first thing to know when a real brick fails
  let at = 'hello';
  const report = onProgress;
  onProgress = (p) => {
    at = `${p.stage} ${p.done}/${p.total}`;
    report(p);
  };
  try {
    await flashSteps(link, image, onProgress, (s) => (at = s));
  } catch (e) {
    e.message = `${e.message} (${at})`;
    throw e;
  }
}

async function flashSteps(link, image, onProgress, step) {
  if (!isFirmwareImage(image)) throw new Error('not an NXT firmware image');
  // the whole flash: a shorter image must not leave the old file system behind it
  const size = FLASH_SIZE;
  const data = new Uint8Array(size).fill(0xff);
  data.set(image);
  const pages = size / PAGE;
  const s = new Samba(link);

  await s.hello();
  step('clock');
  await s.writeWord(PMC_MCKR, 7);
  onProgress({ stage: 'unlock', done: 0, total: 16 });
  for (let i = 0; i < 16; i++) {
    await s.flashReady();
    await s.writeWord(MC_FMR, FMR_UNLOCK);
    await s.writeWord(MC_FCR, (0x5a000004 | ((i * 64) << 8)) >>> 0);
    await s.writeWord(MC_FMR, FMR_WRITE);
    onProgress({ stage: 'unlock', done: i + 1, total: 16 });
  }
  await s.flashReady();
  step('routine');
  await s.send(ROUTINE_ADDR, FLASH_ROUTINE);

  // No status reads between pages, as in libnxt: the routine itself waits until its page is
  // written before it returns, and on a real NXT (2026-12-18) a read sent while the routine
  // was still running left the monitor silent (after 43 pages).
  for (let p = 0; p < pages; p++) {
    step(`page ${p}`);
    await s.writeWord(PAGENUM_ADDR, p);
    await s.send(BUFFER_ADDR, data.subarray(p * PAGE, (p + 1) * PAGE));
    await s.go(ROUTINE_ADDR);
    onProgress({ stage: 'write', done: p + 1, total: pages });
  }
  await s.flashReady();

  const CHUNK = 4096;
  for (let off = 0; off < size; off += CHUNK) {
    const n = Math.min(CHUNK, size - off);
    const got = await s.receive(FLASH_BASE + off, n);
    for (let i = 0; i < n; i++) {
      if (got[i] !== data[off + i]) {
        throw new Error(`flash check failed at 0x${(FLASH_BASE + off + i).toString(16)}`);
      }
    }
    onProgress({ stage: 'verify', done: off + n, total: size });
  }

  onProgress({ stage: 'start', done: 1, total: 1 });
  await s.go(FLASH_BASE);
}
