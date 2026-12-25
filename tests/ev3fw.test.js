import { describe, it, expect } from 'vitest';
import { crc32, Ev3Bootloader } from '../src/lib/ev3fw.js';

// a pretend EV3 in update mode: keeps a flash, answers the firmware commands
class FakeBootloader {
  constructor(size) {
    this.flash = new Uint8Array(size).fill(0xff);
    this.opened = false;
    this.listeners = [];
    this.at = 0;
    this.started = false;
  }
  async open() { this.opened = true; }
  async close() {}
  addEventListener(_, f) { this.listeners.push(f); }
  removeEventListener() {}
  async sendReport(id, report) {
    expect(id).toBe(0);
    expect(report.length).toBe(1024);
    const len = report[0] | (report[1] << 8);
    const m = report.subarray(2, 2 + len);
    expect(m[2]).toBe(0x01);
    const cmd = m[3];
    const p = m.subarray(4);
    const dv = new DataView(p.buffer, p.byteOffset, p.byteLength);
    let data = [];
    if (cmd === 0xf3) this.flash.fill(0);
    else if (cmd === 0xf1) this.at = dv.getUint32(0, true);
    else if (cmd === 0xf2) { this.flash.set(p, this.at); this.at += p.length; }
    else if (cmd === 0xf5) { const c = crc32(this.flash.subarray(dv.getUint32(0, true), dv.getUint32(4, true))); data = [c & 0xff, (c >> 8) & 0xff, (c >> 16) & 0xff, c >>> 24]; }
    else if (cmd === 0xf6) data = [6, 0, 0, 0, 3, 0, 0, 0];
    else if (cmd === 0xf4) this.started = true;
    const reply = new Uint8Array(1024);
    const body = [m[0], m[1], 0x03, cmd, 0, ...data];
    reply[0] = body.length;
    reply.set(body, 2);
    queueMicrotask(() => this.listeners.forEach((f) => f({ data: new DataView(reply.buffer) })));
  }
}

describe('EV3 firmware update', () => {
  it('crc32 is zlib’s', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('erases, writes padded, checks the CRC and starts', async () => {
    const dev = new FakeBootloader(5000);
    const bl = new Ev3Bootloader(dev);
    await bl.open();
    expect(await bl.version()).toEqual({ hardware: 0.6, eeprom: 0.3 });
    const image = Uint8Array.from({ length: 3001 }, (_, i) => (i * 7) & 0xff);
    const stages = new Set();
    await bl.flash(image, (p) => stages.add(p.stage), 5000);
    expect([...dev.flash.subarray(0, 3001)]).toEqual([...image]);
    expect(dev.flash.subarray(3001).every((b) => b === 0)).toBe(true);
    expect(dev.started).toBe(true);
    expect([...stages]).toEqual(['erase', 'write', 'verify', 'start']);
  });
  it('stops when the brick’s CRC differs', async () => {
    const dev = new FakeBootloader(3000);
    const orig = dev.sendReport.bind(dev);
    dev.sendReport = async (id, r) => { if (r[5] === 0xf2) r[8] ^= 1; return orig(id, r); };
    const bl = new Ev3Bootloader(dev);
    await bl.open();
    await expect(bl.flash(new Uint8Array(2000).fill(1), null, 3000)).rejects.toThrow(/checksums differ/);
    expect(dev.started).toBe(false);
  });
});
