import { describe, it, expect } from 'vitest';
import { FLASH_ROUTINE, FLASH_SIZE, flashFirmware, isFirmwareImage } from '../src/lib/samba.js';

// ---- a tiny ARM (ARMv4, ARM state) model: just what a page-writing routine needs ----
// Decoded from the ARM Architecture Reference Manual, independently of how the routine was written.
function runArm(mem, entry, { maxSteps = 10000 } = {}) {
  const r = new Uint32Array(16);
  const LR_MAGIC = 0xdead0000;
  for (let i = 0; i < 13; i++) r[i] = 0x1000 + i; // the monitor's own values
  r[13] = 0x20f000; // the monitor's stack, top of RAM
  const before = Array.from(r);
  r[14] = LR_MAGIC;
  r[15] = entry;
  let N = 0, Z = 0, C = 0, V = 0;
  const cond = (c) => [Z, !Z, C, !C, N, !N, V, !V, C && !Z, !C || Z, N === V, N !== V, !Z && N === V, Z || N !== V, 1][c];
  const ror = (v, n) => ((v >>> n) | (v << (32 - n))) >>> 0;
  for (let step = 0; step < maxSteps; step++) {
    const pc = r[15];
    if (pc === LR_MAGIC) return { r, before };
    const ins = mem.read32(pc);
    r[15] = pc + 4;
    if (!cond(ins >>> 28)) continue;
    const reg = (n) => (n === 15 ? pc + 8 : r[n]) >>> 0;
    if ((ins & 0x0ffffff0) === 0x012fff10) { r[15] = reg(ins & 15) & ~1; continue; } // BX
    const kind = (ins >>> 25) & 7;
    if (kind === 5) { // B / BL
      let off = ins & 0xffffff;
      if (off & 0x800000) off -= 0x1000000;
      if (ins & (1 << 24)) r[14] = pc + 4;
      r[15] = (pc + 8 + off * 4) >>> 0;
      continue;
    }
    if (kind === 4) { // LDM / STM
      const P = (ins >>> 24) & 1, U = (ins >>> 23) & 1, S = (ins >>> 22) & 1, W = (ins >>> 21) & 1, L = (ins >>> 20) & 1;
      if (S) throw new Error('LDM/STM ^ not modelled');
      const rn = (ins >>> 16) & 15;
      const list = [];
      for (let i = 0; i < 16; i++) if (ins & (1 << i)) list.push(i);
      let addr = r[rn];
      const start = U ? (P ? addr + 4 : addr) : (P ? addr - 4 * list.length : addr - 4 * list.length + 4);
      list.forEach((reg, k) => {
        const a = (start + 4 * k) >>> 0;
        if (L) r[reg] = mem.read32(a); else mem.write32(a, reg === 15 ? pc + 12 : r[reg]);
      });
      if (W) r[rn] = (U ? addr + 4 * list.length : addr - 4 * list.length) >>> 0;
      continue;
    }
    if (kind === 2 || kind === 3) { // LDR / STR, immediate offset only
      if (kind === 3) throw new Error(`register offset not modelled: ${ins.toString(16)}`);
      const P = (ins >>> 24) & 1, U = (ins >>> 23) & 1, B = (ins >>> 22) & 1, W = (ins >>> 21) & 1, L = (ins >>> 20) & 1;
      if (B) throw new Error('byte access not modelled');
      const rn = (ins >>> 16) & 15, rd = (ins >>> 12) & 15, off = ins & 0xfff;
      const base = reg(rn);
      const moved = (U ? base + off : base - off) >>> 0;
      const addr = P ? moved : base;
      if (L) r[rd] = mem.read32(addr); else mem.write32(addr, reg(rd));
      if (!P || W) r[rn] = moved;
      continue;
    }
    if (kind === 0 || kind === 1) { // data processing
      const I = (ins >>> 25) & 1, op = (ins >>> 21) & 15, S = (ins >>> 20) & 1;
      const rn = (ins >>> 16) & 15, rd = (ins >>> 12) & 15;
      let op2;
      if (I) op2 = ror(ins & 0xff, ((ins >>> 8) & 15) * 2);
      else {
        if (ins & 0x10) throw new Error('register shift not modelled');
        const type = (ins >>> 5) & 3, amt = (ins >>> 7) & 31;
        if (type !== 0) throw new Error('only LSL modelled');
        op2 = (reg(ins & 15) << amt) >>> 0;
      }
      const a = reg(rn);
      let res, write = true, arith = null;
      switch (op) {
        case 0: res = a & op2; break; // AND
        case 2: res = a - op2; arith = 'sub'; break; // SUB
        case 4: res = a + op2; arith = 'add'; break; // ADD
        case 8: res = a & op2; write = false; break; // TST
        case 10: res = a - op2; arith = 'sub'; write = false; break; // CMP
        case 12: res = a | op2; break; // ORR
        case 13: res = op2; break; // MOV
        case 15: res = ~op2; break; // MVN
        default: throw new Error(`opcode ${op} not modelled`);
      }
      const r32 = res >>> 0;
      if (S || !write) {
        N = r32 >>> 31; Z = r32 === 0 ? 1 : 0;
        if (arith === 'sub') { C = a >= op2 ? 1 : 0; V = (((a ^ op2) & (a ^ r32)) >>> 31); }
        if (arith === 'add') { C = res > 0xffffffff ? 1 : 0; V = ((~(a ^ op2) & (a ^ r32)) >>> 31); }
      }
      if (write) r[rd] = r32;
      continue;
    }
    throw new Error(`instruction ${ins.toString(16)} not modelled`);
  }
  throw new Error('routine did not return');
}

/** RAM at 0x200000 (64 KB), flash at 0x100000 with a page latch, the flash controller registers. */
function makeChip() {
  const ram = new Uint8Array(64 * 1024 + 4);
  const flash = new Uint8Array(FLASH_SIZE).fill(0xff);
  const latch = new Map(); // word offset in page → value
  const log = [];
  let latchPage = null;
  let fmr = 0;
  let mckr = 0;
  const locked = new Set(Array.from({ length: 16 }, (_, i) => i));
  const mem = {
    read32(a) {
      if (a >= 0x200000 && a < 0x210000) return new DataView(ram.buffer).getUint32(a - 0x200000, true);
      if (a >= 0x100000 && a < 0x140000) return new DataView(flash.buffer).getUint32(a - 0x100000, true);
      if (a === 0xffffff68) return 1; // ready
      if (a === 0xffffff60) return fmr;
      throw new Error(`read ${a.toString(16)}`);
    },
    write32(a, v) {
      if (a & 3) throw new Error('unaligned');
      if (a >= 0x200000 && a < 0x210000) return new DataView(ram.buffer).setUint32(a - 0x200000, v, true);
      if (a >= 0x100000 && a < 0x140000) {
        const page = (a - 0x100000) >> 8;
        if (latchPage != null && latchPage !== page) throw new Error('latch mixes pages');
        latchPage = page;
        latch.set((a & 0xff) >> 2, v >>> 0);
        return;
      }
      if (a === 0xffffff60) { fmr = v; return; }
      if (a === 0xfffffc30) { mckr = v; return; }
      if (a === 0xffffff64) {
        if (v >>> 24 !== 0x5a) throw new Error('bad key');
        const cmd = v & 0xf, page = (v >>> 8) & 0x3ff;
        log.push({ cmd, page });
        if (cmd === 4 && fmr !== 0x00050100) throw new Error('unlock with write timing');
        if (cmd === 4) { locked.delete(page >> 6); return; }
        if (cmd === 1) {
          if (fmr !== 0x00340100) throw new Error('page write without write timing');
          if (locked.has(page >> 6)) throw new Error(`page ${page} is locked`);
          if (latchPage !== page || latch.size !== 64) throw new Error(`latch not full for page ${page}`);
          const dv = new DataView(flash.buffer);
          for (const [w, val] of latch) dv.setUint32(page * 256 + w * 4, val, true);
          latch.clear();
          latchPage = null;
          return;
        }
        throw new Error(`flash command ${cmd}`);
      }
      throw new Error(`write ${a.toString(16)}`);
    },
  };
  return { mem, ram, flash, log, get fmr() { return fmr; }, get mckr() { return mckr; } };
}

/** A fake SAM-BA monitor in normal mode, behind the link interface flashFirmware uses. */
function makeMonitor(chip) {
  const out = [];
  let pending = null; // S command waiting for its data
  const started = [];
  const text = (b) => new TextDecoder().decode(b);
  const link = {
    async write(bytes) {
      bytes = new Uint8Array(bytes);
      if (pending) {
        // S data may come in several transfers
        chip.ram.set(bytes, pending.addr - 0x200000);
        pending.addr += bytes.length;
        pending.len -= bytes.length;
        if (pending.len < 0) throw new Error('more S data than announced');
        if (pending.len === 0) pending = null;
        return;
      }
      const m = /^([NWwSRG])([0-9A-F]{8})?(?:,([0-9A-F]+))?#$/.exec(text(bytes));
      if (!m) throw new Error(`bad command ${text(bytes)}`);
      const [, c, a, b] = m;
      const addr = a ? parseInt(a, 16) : 0, val = b ? parseInt(b, 16) : 0;
      if (c === 'N') out.push(0x0a, 0x0d);
      else if (c === 'W') chip.mem.write32(addr, val);
      else if (c === 'w') { const v = chip.mem.read32(addr); out.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24); }
      else if (c === 'S') pending = { addr, len: val };
      else if (c === 'R') { for (let i = 0; i < val; i++) out.push(chip.flash[addr - 0x100000 + i]); out.push(0); }
      else if (c === 'G') {
        if (addr === 0x100000) started.push(addr);
        else runArm(chip.mem, addr);
      }
    },
    async read(n) {
      if (out.length < n) throw new Error('no answer');
      return Uint8Array.from(out.splice(0, n));
    },
  };
  return { link, started };
}

function fakeImage(size) {
  const img = new Uint8Array(size);
  for (let i = 0; i < size; i++) img[i] = (i * 31 + (i >> 8) * 7) & 255;
  new DataView(img.buffer).setUint32(0, 0xe59ff018, true); // ldr pc, [pc, #0x18]
  return img;
}

describe('SAM-BA flashing', () => {
  it('the routine copies a page into the latch and writes it', () => {
    const chip = makeChip();
    chip.ram.set(FLASH_ROUTINE, 0x2000);
    const page = Uint8Array.from({ length: 256 }, (_, i) => 255 - i);
    chip.ram.set(page, 0x2100);
    new DataView(chip.ram.buffer).setUint32(0x2300, 37, true);
    chip.mem.write32(0xffffff60, 0x00050100);
    for (let i = 0; i < 16; i++) chip.mem.write32(0xffffff64, 0x5a000004 | ((i * 64) << 8));
    chip.mem.write32(0xffffff60, 0x00340100);
    const { r } = runArm(chip.mem, 0x202000);
    expect(chip.flash.subarray(37 * 256, 38 * 256)).toEqual(page);
    expect(r[13]).toBe(0x210000); // stack moved to the top of RAM, balanced there
    for (let i = 0; i < 13; i++) expect(r[i]).toBe(0x1000 + i); // the monitor's registers untouched
    expect(chip.log.at(-1)).toEqual({ cmd: 1, page: 37 });
  });

  it('flashes a whole image, checks it and starts it', async () => {
    const chip = makeChip();
    const { link, started } = makeMonitor(chip);
    const img = fakeImage(FLASH_SIZE);
    const stages = new Set();
    await flashFirmware(link, img, (p) => stages.add(p.stage));
    expect(chip.flash).toEqual(img);
    expect(chip.fmr).toBe(0x00340100);
    expect(chip.mckr).toBe(7);
    expect(chip.log.filter((e) => e.cmd === 4).map((e) => e.page)).toEqual(Array.from({ length: 16 }, (_, i) => i * 64));
    expect(started).toEqual([0x100000]);
    expect([...stages]).toEqual(['unlock', 'write', 'verify', 'start']);
  });

  it('pads a short image with erased bytes', async () => {
    const chip = makeChip();
    chip.flash.fill(0);
    const { link } = makeMonitor(chip);
    const img = fakeImage(1000 * 4 + 3);
    await flashFirmware(link, img);
    expect(chip.flash.subarray(0, img.length)).toEqual(img);
    expect(chip.flash.subarray(img.length).every((b) => b === 0xff)).toBe(true);
  });

  it('stops when the read-back differs', async () => {
    const chip = makeChip();
    const { link } = makeMonitor(chip);
    const write = chip.mem.write32;
    chip.mem.write32 = (a, v) => write(a, a === 0x100100 ? v ^ 1 : v); // one bad bit in page 1
    await expect(flashFirmware(link, fakeImage(FLASH_SIZE))).rejects.toThrow(/check failed at 0x100100/);
  });

  it('recognises firmware images', () => {
    expect(isFirmwareImage(fakeImage(FLASH_SIZE))).toBe(true);
    expect(isFirmwareImage(new Uint8Array(FLASH_SIZE))).toBe(false);
    expect(isFirmwareImage(fakeImage(FLASH_SIZE + 4))).toBe(false);
  });
});

describe('bundled firmware', () => {
  it('is the NXT Improved Firmware image the dialog expects', async () => {
    const { readFileSync } = await import('node:fs');
    const { createHash } = await import('node:crypto');
    const img = new Uint8Array(readFileSync(new URL('../public/firmware/nxt-firmware-1.29.8.rfw', import.meta.url)));
    expect(isFirmwareImage(img)).toBe(true);
    const dialog = readFileSync(new URL('../src/components/FirmwareDialog.vue', import.meta.url), 'utf8');
    expect(dialog).toContain(createHash('sha256').update(img).digest('hex'));
  });
});
