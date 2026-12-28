// LEGO MINDSTORMS EV3 program files (.rbf), by the EV3 Firmware Developer Kit (sections 3 and 4):
// a builder that writes them and a small virtual machine that runs them (tests, the EV3 simulator).
//
// File: image header [ "LEGO" | image size u32 | version u16 | objects u16 | global bytes u32 ],
// then a 12-byte header per object [ offset to instructions u32 | owner u16 | triggers u16 |
// local bytes u32 ], then the byte codes. Object 1 is the main VMTHREAD; BLOCK objects belong to
// it (owner 1), start when triggered (opOBJECT_TRIG) and are waited for (opOBJECT_WAIT).
// Everything here lives in global variables (byte offsets from the start of the globals, aligned).
//
// Parameters: LC0 (−31..31 in one byte), LC1/LC2/LC4 = 0x81/0x82/0x83 + little-endian value,
// LCS = 0x84 + text + 0, GV0 = 0x60 | offset (< 32), GV1/GV2/GV4 = 0xE1/0xE2/0xE3 + offset.
// A float parameter given as a constant must be 4 bytes (0x83 + IEEE bits, "LCF"): the firmware
// reads the constant's bits as they are. Jumps: LC2 offset from the end of the jump instruction.

export const OP = {
  NOP: 0x01, PROGRAM_STOP: 0x02, OBJECT_START: 0x05, OBJECT_TRIG: 0x06, OBJECT_WAIT: 0x07, OBJECT_END: 0x0a,
  ADD32: 0x12, ADDF: 0x13, SUB32: 0x16, SUBF: 0x17, MULF: 0x1b, DIVF: 0x1f,
  MOVE8_8: 0x30, MOVE8_F: 0x33, MOVE16_F: 0x37, MOVE32_32: 0x3a, MOVE32_F: 0x3b, MOVEF_8: 0x3c, MOVEF_16: 0x3d, MOVEF_32: 0x3e, MOVEF_F: 0x3f,
  JR: 0x40, JR_LTF: 0x67, JR_GTF: 0x6b, JR_EQ8: 0x6c, JR_EQF: 0x6f, JR_NEQ8: 0x70, JR_NEQF: 0x73, JR_LTEQF: 0x77, JR_GTEQF: 0x7b,
  CP_LTF: 0x47, CP_GTF: 0x4b, CP_EQF: 0x4f, CP_NEQF: 0x53, CP_LTEQF: 0x57, CP_GTEQF: 0x5b,
  STRINGS: 0x7d, UI_READ: 0x81, UI_DRAW: 0x84, TIMER_WAIT: 0x85, TIMER_READY: 0x86, TIMER_READ: 0x87,
  MATH: 0x8d, RANDOM: 0x8e, SOUND: 0x94, SOUND_READY: 0x96, INPUT_DEVICE: 0x99, INPUT_READY: 0x9c, INPUT_READSI: 0x9d,
  OUTPUT_STOP: 0xa3, OUTPUT_POWER: 0xa4, OUTPUT_SPEED: 0xa5, OUTPUT_START: 0xa6, OUTPUT_TEST: 0xa9,
  OUTPUT_STEP_SPEED: 0xae, OUTPUT_CLR_COUNT: 0xb2, OUTPUT_GET_COUNT: 0xb3, OUTPUT_PRG_STOP: 0xb4,
};
export const MATH = { EXP: 0x01, MOD: 0x02, FLOOR: 0x03, CEIL: 0x04, ROUND: 0x05, ABS: 0x06, NEGATE: 0x07, SQRT: 0x08, LOG: 0x09, LN: 0x0a, POW: 0x14 };
export const STRINGS = { ADD: 0x02, DUPLICATE: 0x05, VALUE_FORMATTED: 0x0b };
export const SOUND = { BREAK: 0x00, TONE: 0x01, PLAY: 0x02 };
export const DRAW = { UPDATE: 0x00, PIXEL: 0x02, LINE: 0x03, CIRCLE: 0x04, TEXT: 0x05, FILLWINDOW: 0x13 };
export const UI_READ = { GET_VBATT: 0x01 };
// opINPUT_DEVICE READY_SI: layer, port, type, mode, VALUES, then VALUES float outputs (the IR sensor's seek mode: 8)
export const INPUT_DEVICE = { READY_SI: 0x1d };
export const VERSION = 104; // byte code version 1.04, as the LEGO software writes it

const enc = new TextEncoder();
const dec = new TextDecoder();

// ---- parameter encoders (each returns the bytes of one parameter)
/** An integer constant in the shortest form. */
export function lc(v) {
  v = Math.round(v);
  if (v >= -31 && v <= 31) return [v & 0x3f];
  if (v >= -128 && v <= 127) return [0x81, v & 0xff];
  if (v >= -32768 && v <= 32767) return [0x82, v & 0xff, (v >> 8) & 0xff];
  return [0x83, v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
}
/** A float constant (always 4 bytes). */
export function lcf(v) {
  const b = new Uint8Array(new Float32Array([v]).buffer);
  return [0x83, ...b];
}
/** A text constant. */
export const lcs = (s) => [0x84, ...enc.encode(s), 0];
/** A global variable at this byte offset. */
export function gv(off) {
  if (off < 32) return [0x60 | off];
  if (off <= 0xff) return [0xe1, off];
  if (off <= 0xffff) return [0xe2, off & 0xff, off >> 8];
  return [0xe3, off & 0xff, (off >> 8) & 0xff, (off >> 16) & 0xff, off >>> 24];
}

class CodeWriter {
  constructor(header) {
    this.header = header; // { owner, triggers }
    this.code = [];
    this.labels = new Map();
    this.fixups = [];
    this.nextLabel = 0;
  }
  label() {
    return { label: this.nextLabel++ };
  }
  place(l) {
    this.labels.set(l.label, this.code.length);
  }
  /** One instruction: params are encoded parameters (byte arrays) or labels (jump offsets). */
  op(opcode, ...params) {
    this.code.push(opcode);
    const pending = [];
    for (const p of params) {
      if (p && typeof p === 'object' && 'label' in p) {
        pending.push({ at: this.code.length, l: p.label });
        this.code.push(0x82, 0, 0);
      } else this.code.push(...p);
    }
    for (const f of pending) this.fixups.push({ ...f, end: this.code.length });
  }
  resolve() {
    for (const f of this.fixups) {
      const to = this.labels.get(f.l);
      if (to == null) throw new Error('label not placed');
      const off = to - f.end;
      if (off < -32768 || off > 32767) throw new Error('jump too far');
      this.code[f.at + 1] = off & 0xff;
      this.code[f.at + 2] = (off >> 8) & 0xff;
    }
    return this.code;
  }
}

export class RbfBuilder {
  constructor() {
    this.globals = 0;
    this.objects = [];
  }
  /** Room for a global variable; returns its byte offset. */
  global(size, align = Math.min(4, size)) {
    this.globals = Math.ceil(this.globals / align) * align;
    const at = this.globals;
    this.globals += size;
    return at;
  }
  float() {
    return this.global(4);
  }
  int32() {
    return this.global(4);
  }
  int16() {
    return this.global(2);
  }
  int8() {
    return this.global(1);
  }
  /** A text buffer (zero-terminated, `size` bytes with the zero). */
  str(size = 64) {
    return this.global(size, 1);
  }
  /** The main thread (object 1): call first. */
  thread() {
    const w = new CodeWriter({ owner: 0, triggers: 0 });
    this.objects.push(w);
    w.id = this.objects.length;
    return w;
  }
  /** A block of the main thread, started by opOBJECT_TRIG (its id: w.id). */
  block() {
    const w = new CodeWriter({ owner: 1, triggers: 1 });
    this.objects.push(w);
    w.id = this.objects.length;
    return w;
  }
  build() {
    const codes = this.objects.map((w) => w.resolve());
    const headerSize = 16 + 12 * codes.length;
    const offsets = [];
    let at = headerSize;
    for (const c of codes) {
      at = Math.ceil(at / 4) * 4; // objects start aligned
      offsets.push(at);
      at += c.length;
    }
    const size = Math.ceil(at / 4) * 4;
    const out = new Uint8Array(size).fill(OP.NOP); // gaps hold no-ops, not opERROR (0x00)
    const dv = new DataView(out.buffer);
    out.set(enc.encode('LEGO'), 0);
    dv.setUint32(4, size, true);
    dv.setUint16(8, VERSION, true);
    dv.setUint16(10, codes.length, true);
    dv.setUint32(12, Math.ceil(this.globals / 4) * 4, true);
    this.objects.forEach((w, i) => {
      const h = 16 + 12 * i;
      dv.setUint32(h, offsets[i], true);
      dv.setUint16(h + 4, w.header.owner, true);
      dv.setUint16(h + 6, w.header.triggers, true);
      dv.setUint32(h + 8, 0, true);
      out.set(codes[i], offsets[i]);
    });
    return out;
  }
}

// ---- the virtual machine: only the instructions the compiler writes (features/blocks/ev3code.js)

/** Header and objects of a file. */
export function parseRbf(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dec.decode(bytes.subarray(0, 4)) !== 'LEGO') throw new Error('not an EV3 program');
  const n = dv.getUint16(10, true);
  const objects = [];
  for (let i = 0; i < n; i++) {
    const h = 16 + 12 * i;
    objects.push({ id: i + 1, ip: dv.getUint32(h, true), owner: dv.getUint16(h + 4, true), triggers: dv.getUint16(h + 6, true), locals: dv.getUint32(h + 8, true) });
  }
  return { size: dv.getUint32(4, true), version: dv.getUint16(8, true), globals: dv.getUint32(12, true), objects };
}

// what each instruction reads: i8 i16 i32 f s (in), o8 o16 o32 of os (out), j (jump offset)
const SIG = {
  [OP.NOP]: [], [OP.OBJECT_START]: ['i16'], [OP.OBJECT_TRIG]: ['i16'], [OP.OBJECT_WAIT]: ['i16'], [OP.OBJECT_END]: [],
  [OP.ADD32]: ['i32', 'i32', 'o32'], [OP.SUB32]: ['i32', 'i32', 'o32'],
  [OP.ADDF]: ['f', 'f', 'of'], [OP.SUBF]: ['f', 'f', 'of'], [OP.MULF]: ['f', 'f', 'of'], [OP.DIVF]: ['f', 'f', 'of'],
  [OP.MOVE8_8]: ['i8', 'o8'], [OP.MOVE8_F]: ['i8', 'of'], [OP.MOVE16_F]: ['i16', 'of'], [OP.MOVE32_32]: ['i32', 'o32'], [OP.MOVE32_F]: ['i32', 'of'],
  [OP.MOVEF_8]: ['f', 'o8'], [OP.MOVEF_16]: ['f', 'o16'], [OP.MOVEF_32]: ['f', 'o32'], [OP.MOVEF_F]: ['f', 'of'],
  [OP.JR]: ['j'], [OP.JR_EQ8]: ['i8', 'i8', 'j'], [OP.JR_NEQ8]: ['i8', 'i8', 'j'],
  [OP.JR_LTF]: ['f', 'f', 'j'], [OP.JR_GTF]: ['f', 'f', 'j'], [OP.JR_EQF]: ['f', 'f', 'j'], [OP.JR_NEQF]: ['f', 'f', 'j'], [OP.JR_LTEQF]: ['f', 'f', 'j'], [OP.JR_GTEQF]: ['f', 'f', 'j'],
  [OP.CP_LTF]: ['f', 'f', 'o8'], [OP.CP_GTF]: ['f', 'f', 'o8'], [OP.CP_EQF]: ['f', 'f', 'o8'], [OP.CP_NEQF]: ['f', 'f', 'o8'], [OP.CP_LTEQF]: ['f', 'f', 'o8'], [OP.CP_GTEQF]: ['f', 'f', 'o8'],
  [OP.TIMER_WAIT]: ['i32', 'o32'], [OP.TIMER_READY]: ['i32'], [OP.TIMER_READ]: ['o32'], [OP.RANDOM]: ['i16', 'i16', 'o16'],
  [OP.SOUND_READY]: [], [OP.INPUT_READY]: ['i8', 'i8'], [OP.INPUT_READSI]: ['i8', 'i8', 'i8', 'i8', 'of'],
  [OP.OUTPUT_STOP]: ['i8', 'i8', 'i8'], [OP.OUTPUT_POWER]: ['i8', 'i8', 'i8'], [OP.OUTPUT_SPEED]: ['i8', 'i8', 'i8'], [OP.OUTPUT_START]: ['i8', 'i8'],
  [OP.OUTPUT_TEST]: ['i8', 'i8', 'o8'], [OP.OUTPUT_STEP_SPEED]: ['i8', 'i8', 'i8', 'i32', 'i32', 'i32', 'i8'],
  [OP.OUTPUT_CLR_COUNT]: ['i8', 'i8'], [OP.OUTPUT_GET_COUNT]: ['i8', 'i8', 'o32'], [OP.OUTPUT_PRG_STOP]: [],
};
const SUB_SIG = {
  [OP.MATH]: { [MATH.MOD]: ['f', 'f', 'of'], [MATH.POW]: ['f', 'f', 'of'], default: ['f', 'of'] },
  [OP.STRINGS]: { [STRINGS.ADD]: ['s', 's', 'os'], [STRINGS.DUPLICATE]: ['s', 'os'], [STRINGS.VALUE_FORMATTED]: ['f', 's', 'i8', 'os'] },
  [OP.SOUND]: { [SOUND.BREAK]: [], [SOUND.TONE]: ['i8', 'i16', 'i16'], [SOUND.PLAY]: ['i8', 's'] },
  [OP.UI_DRAW]: { [DRAW.UPDATE]: [], [DRAW.PIXEL]: ['i8', 'i16', 'i16'], [DRAW.LINE]: ['i8', 'i16', 'i16', 'i16', 'i16'], [DRAW.CIRCLE]: ['i8', 'i16', 'i16', 'i16'], [DRAW.TEXT]: ['i8', 'i16', 'i16', 's'], [DRAW.FILLWINDOW]: ['i8', 'i16', 'i16'] },
  [OP.UI_READ]: { [UI_READ.GET_VBATT]: ['of'] },
  [OP.INPUT_DEVICE]: { [INPUT_DEVICE.READY_SI]: ['i8', 'i8', 'i8', 'i8', 'i8'] }, // + VALUES outputs, read below
};

/** printf-like formatting for VALUE_FORMATTED: only %.<n>f, as the compiler writes it */
function formatValue(fmt, v) {
  const m = /^%\.(\d)f$/.exec(fmt);
  if (!m) throw new Error('format ' + fmt);
  return v.toFixed(Number(m[1]));
}

/**
 * Runs an .rbf file. io: { tick() ms, outputPower/outputSpeed(port, v), outputStart(port),
 * outputStop(port, brake), outputStep(port, speed, steps, brake), outputBusy(port),
 * getCount(port), clrCount(port), readSi(port, mode), readSiValues?(port, mode, n), tone(hz, ms), soundBusy(), stopSound(),
 * drawText(x, y, text), fill(y0, y1), update(), battery() }.
 */
export class RbfVm {
  constructor(bytes, io) {
    this.bytes = bytes;
    this.dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.io = io;
    const h = parseRbf(bytes);
    this.mem = new DataView(new ArrayBuffer(Math.max(4, h.globals)));
    this.objects = h.objects.map((o) => ({ ...o, start: o.ip, state: o.id === 1 ? 'run' : 'idle', left: o.triggers, timer: null }));
    this.finished = false;
  }
  get(off, type = 'f') {
    return type === 'f' ? this.mem.getFloat32(off, true) : type === 'i32' ? this.mem.getInt32(off, true) : type === 'i16' ? this.mem.getInt16(off, true) : this.mem.getInt8(off);
  }
  text(off) {
    const b = new Uint8Array(this.mem.buffer, off);
    const end = b.indexOf(0);
    return dec.decode(b.subarray(0, end < 0 ? b.length : end));
  }
  setText(off, s) {
    const b = enc.encode(s);
    const m = new Uint8Array(this.mem.buffer);
    m.set(b, off);
    m[off + b.length] = 0;
  }

  /** Run up to `budget` instructions over all running objects; false once the program is over. */
  run(budget = 1000) {
    while (budget > 0 && !this.finished) {
      const runnable = this.objects.filter((o) => o.state === 'run');
      if (!runnable.length) break;
      let progressed = false;
      for (const o of runnable) {
        for (let k = 0; k < 20 && o.state === 'run' && budget > 0; k++, budget--) {
          const moved = this._step(o);
          if (!moved) break; // waiting: let the others run
          progressed = true;
        }
      }
      if (!progressed) break;
    }
    return !this.finished;
  }

  _param(o, type) {
    const b = this.bytes[o.ip++];
    let ref;
    if (!(b & 0x80)) {
      if (b & 0x40) {
        if (!(b & 0x20)) throw new Error('local variables are not used');
        ref = { g: b & 0x1f };
      } else ref = { c: b & 0x20 ? (b & 0x3f) - 64 : b & 0x3f, size: 0 };
    } else if (b === 0x84) {
      const end = this.bytes.indexOf(0, o.ip);
      ref = { s: dec.decode(this.bytes.subarray(o.ip, end)) };
      o.ip = end + 1;
    } else {
      const size = [0, 1, 2, 4][b & 0x07];
      if (!size) throw new Error('parameter ' + b.toString(16));
      const at = o.ip;
      o.ip += size;
      const v = size === 1 ? this.dv.getInt8(at) : size === 2 ? this.dv.getInt16(at, true) : this.dv.getInt32(at, true);
      if (b & 0x40) {
        if (!(b & 0x20)) throw new Error('local variables are not used');
        ref = { g: size === 4 ? v >>> 0 : size === 2 ? v & 0xffff : v & 0xff };
      } else ref = { c: v, size, at };
    }
    if (type === 'j') {
      if (ref.size !== 2) throw new Error('jump offsets are LC2');
      return ref.c;
    }
    if (type[0] === 'o') {
      if (ref.g == null) throw new Error('output to a constant');
      return ref.g;
    }
    if (type === 's') {
      if (ref.g != null) this._srcG.push(ref.g);
      return ref.s ?? (ref.g != null ? this.text(ref.g) : String(ref.c));
    }
    if (ref.g != null) return this.get(ref.g, type);
    if (ref.s != null) throw new Error('text where a number goes');
    if (type === 'f') {
      // a float constant must carry its IEEE bits (LCF); a short 0 is 0.0 as well
      if (ref.size !== 4 && ref.c !== 0) throw new Error('float constant must be LCF');
      return ref.size === 4 ? this.dv.getFloat32(ref.at, true) : 0;
    }
    return ref.c;
  }
  _out(off, type, v) {
    if (type === 'of') this.mem.setFloat32(off, v, true);
    else if (type === 'o32') this.mem.setInt32(off, v, true);
    else if (type === 'o16') this.mem.setInt16(off, v, true);
    else if (type === 'os') this.setText(off, v);
    else this.mem.setInt8(off, v);
  }

  /** One instruction of object o; false when it has to wait (ip stays on the instruction). */
  _step(o) {
    const at = o.ip;
    this._srcG = [];
    const op = this.bytes[o.ip++];
    let sig = SIG[op];
    let cmd;
    if (SUB_SIG[op]) {
      cmd = this._param(o, 'i8');
      sig = SUB_SIG[op][cmd] ?? SUB_SIG[op].default;
    }
    if (!sig) throw new Error(`op 0x${op?.toString(16)} at ${at}`);
    const a = sig.map((t) => this._param(o, t));
    const io = this.io;
    const ports = (nos) => [0, 1, 2, 3].filter((p) => nos & (1 << p));
    const f32 = (v) => Math.fround(v);
    const wait = () => {
      o.ip = at;
      return false;
    };
    switch (op) {
      case OP.NOP: break;
      case OP.OBJECT_TRIG: {
        const t = this.objects[a[0] - 1];
        if (t && t.state !== 'run' && --t.left <= 0) Object.assign(t, { state: 'run', ip: t.start, left: t.triggers });
        break;
      }
      case OP.OBJECT_START: {
        const t = this.objects[a[0] - 1];
        if (t) Object.assign(t, { state: 'run', ip: t.start });
        break;
      }
      case OP.OBJECT_WAIT:
        if (this.objects[a[0] - 1]?.state === 'run') return wait();
        break;
      case OP.OBJECT_END:
        o.state = 'done';
        if (o.id === 1) this.finished = true;
        break;
      case OP.ADD32: this._out(a[2], 'o32', (a[0] + a[1]) | 0); break;
      case OP.SUB32: this._out(a[2], 'o32', (a[0] - a[1]) | 0); break;
      case OP.ADDF: this._out(a[2], 'of', f32(a[0] + a[1])); break;
      case OP.SUBF: this._out(a[2], 'of', f32(a[0] - a[1])); break;
      case OP.MULF: this._out(a[2], 'of', f32(a[0] * a[1])); break;
      case OP.DIVF: this._out(a[2], 'of', f32(a[0] / a[1])); break;
      case OP.MOVE8_8: this._out(a[1], 'o8', a[0]); break;
      case OP.MOVE8_F: case OP.MOVE16_F: case OP.MOVE32_F: case OP.MOVEF_F: this._out(a[1], 'of', a[0]); break;
      case OP.MOVE32_32: this._out(a[1], 'o32', a[0]); break;
      case OP.MOVEF_8: this._out(a[1], 'o8', Math.trunc(a[0])); break;
      case OP.MOVEF_16: this._out(a[1], 'o16', Math.trunc(a[0])); break;
      case OP.MOVEF_32: this._out(a[1], 'o32', Math.trunc(a[0])); break;
      case OP.JR: o.ip += a[0]; break;
      case OP.JR_EQ8: case OP.JR_EQF: if (a[0] === a[1]) o.ip += a[2]; break;
      case OP.JR_NEQ8: case OP.JR_NEQF: if (a[0] !== a[1]) o.ip += a[2]; break;
      case OP.JR_LTF: if (a[0] < a[1]) o.ip += a[2]; break;
      case OP.JR_GTF: if (a[0] > a[1]) o.ip += a[2]; break;
      case OP.JR_LTEQF: if (a[0] <= a[1]) o.ip += a[2]; break;
      case OP.JR_GTEQF: if (a[0] >= a[1]) o.ip += a[2]; break;
      case OP.CP_LTF: this._out(a[2], 'o8', a[0] < a[1] ? 1 : 0); break;
      case OP.CP_GTF: this._out(a[2], 'o8', a[0] > a[1] ? 1 : 0); break;
      case OP.CP_EQF: this._out(a[2], 'o8', a[0] === a[1] ? 1 : 0); break;
      case OP.CP_NEQF: this._out(a[2], 'o8', a[0] !== a[1] ? 1 : 0); break;
      case OP.CP_LTEQF: this._out(a[2], 'o8', a[0] <= a[1] ? 1 : 0); break;
      case OP.CP_GTEQF: this._out(a[2], 'o8', a[0] >= a[1] ? 1 : 0); break;
      case OP.TIMER_WAIT: this._out(a[1], 'o32', (io.tick() + a[0]) | 0); break;
      case OP.TIMER_READY: if (io.tick() < a[0]) return wait(); break;
      case OP.TIMER_READ: this._out(a[0], 'o32', io.tick() | 0); break;
      case OP.RANDOM: this._out(a[2], 'o16', a[0] + Math.floor(Math.random() * (a[1] - a[0] + 1))); break;
      case OP.MATH: {
        const x = a[0];
        const r = {
          [MATH.MOD]: () => x % a[1], [MATH.POW]: () => x ** a[1], [MATH.FLOOR]: () => Math.floor(x), [MATH.CEIL]: () => Math.ceil(x),
          // C's round(): halves away from zero
          [MATH.ROUND]: () => Math.sign(x) * Math.round(Math.abs(x)), [MATH.ABS]: () => Math.abs(x), [MATH.NEGATE]: () => -x,
          [MATH.SQRT]: () => Math.sqrt(x), [MATH.LOG]: () => Math.log10(x), [MATH.LN]: () => Math.log(x), [MATH.EXP]: () => Math.exp(x),
        }[cmd];
        if (!r) throw new Error('math ' + cmd);
        this._out(a[a.length - 1], 'of', f32(r()));
        break;
      }
      case OP.STRINGS: {
        if (cmd === STRINGS.ADD) {
          // like the firmware: the destination is written while the sources are read
          if (this._srcG.includes(a[2])) throw new Error('STRINGS ADD into its own source');
          this._out(a[2], 'os', a[0] + a[1]);
        } else if (cmd === STRINGS.DUPLICATE) this._out(a[1], 'os', a[0]);
        else this._out(a[3], 'os', formatValue(a[1], a[0]).slice(0, a[2] - 1));
        break;
      }
      case OP.SOUND:
        if (cmd === SOUND.TONE) io.tone(a[1], a[2]);
        else if (cmd === SOUND.PLAY) io.playFile?.(a[1]);
        else io.stopSound();
        break;
      case OP.SOUND_READY: if (io.soundBusy()) return wait(); break;
      case OP.UI_DRAW:
        if (cmd === DRAW.TEXT) io.drawText(a[1], a[2], a[3]);
        else if (cmd === DRAW.FILLWINDOW) io.fill(a[1], a[2]);
        else if (cmd === DRAW.PIXEL) io.pixel?.(a[1], a[2]);
        else if (cmd === DRAW.LINE) io.line?.(a[1], a[2], a[3], a[4]);
        else if (cmd === DRAW.CIRCLE) io.circle?.(a[1], a[2], a[3]);
        else io.update();
        break;
      case OP.UI_READ: this._out(a[0], 'of', io.battery()); break;
      case OP.INPUT_READY: break;
      case OP.INPUT_READSI: this._out(a[4], 'of', f32(io.readSi(a[1], a[3]))); break;
      case OP.INPUT_DEVICE: {
        const values = io.readSiValues ? io.readSiValues(a[1], a[3], a[4]) : [io.readSi(a[1], a[3])];
        for (let k = 0; k < a[4]; k++) this._out(this._param(o, 'of'), 'of', f32(values[k] ?? 0));
        break;
      }
      case OP.OUTPUT_POWER: for (const p of ports(a[1])) io.outputPower(p, a[2]); break;
      case OP.OUTPUT_SPEED: for (const p of ports(a[1])) io.outputSpeed(p, a[2]); break;
      case OP.OUTPUT_START: for (const p of ports(a[1])) io.outputStart(p); break;
      case OP.OUTPUT_STOP: for (const p of ports(a[1])) io.outputStop(p, a[2]); break;
      case OP.OUTPUT_PRG_STOP: for (const p of [0, 1, 2, 3]) io.outputStop(p, 0); break;
      case OP.OUTPUT_STEP_SPEED: for (const p of ports(a[1])) io.outputStep(p, a[2], a[3] + a[4] + a[5], a[6]); break;
      case OP.OUTPUT_TEST: this._out(a[2], 'o8', ports(a[1]).some((p) => io.outputBusy(p)) ? 1 : 0); break;
      case OP.OUTPUT_CLR_COUNT: for (const p of ports(a[1])) io.clrCount(p); break;
      case OP.OUTPUT_GET_COUNT: this._out(a[2], 'o32', Math.round(io.getCount(a[1]))); break;
      default: throw new Error(`op 0x${op.toString(16)}`);
    }
    return true;
  }
}
