// NXT executable files (.rxe): a builder that writes them and a small virtual machine that runs
// them. Format and instructions per LEGO's "NXT Executable File Specification" 1.0 (firmware 1.03;
// later firmware runs the same files). The builder covers what the block compiler needs:
// scalars, byte arrays and strings, clusters (syscall parameters), clumps that run in parallel.
//
// Layout of a file: 38-byte header, dataspace (table of contents, static defaults, dynamic
// defaults with the dope vector array), clump records, codespace (16-bit words). Little endian,
// every segment starts on an even offset.
//
// An instruction's first word: byte 0 = opcode, byte 1 = size in bytes << 4 | flags
// (flags low 3 bits = comparison code). Jumps are relative to the jumping instruction, in words.
//
// The VM is for tests and for the NXT simulator: it reads the file the way the brick does
// (the table of contents, defaults, dope vectors, clump records) and executes the instructions the
// builder emits. It does not try to be cycle-exact.

export const TC = { VOID: 0, UBYTE: 1, SBYTE: 2, UWORD: 3, SWORD: 4, ULONG: 5, SLONG: 6, ARRAY: 7, CLUSTER: 8, MUTEX: 9 };
const SIZE = { 1: 1, 2: 1, 3: 2, 4: 2, 5: 4, 6: 4, 9: 4 };

export const OP = {
  ADD: 0x00, SUB: 0x01, NEG: 0x02, MUL: 0x03, DIV: 0x04, MOD: 0x05, AND: 0x06, OR: 0x07, XOR: 0x08, NOT: 0x09,
  CMP: 0x11, TST: 0x12, INDEX: 0x15, ARRSIZE: 0x17, ARRBUILD: 0x18, ARRINIT: 0x1a, MOV: 0x1b, SET: 0x1c,
  NUMTOSTRING: 0x1f, STRCAT: 0x21, JMP: 0x25, BRCMP: 0x26, BRTST: 0x27, SYSCALL: 0x28, STOP: 0x29,
  FINCLUMP: 0x2a, FINCLUMPIMMED: 0x2b, SETIN: 0x30, SETOUT: 0x31, GETIN: 0x32, GETOUT: 0x33, GETTICK: 0x35,
};
export const CC = { LT: 0, GT: 1, LE: 2, GE: 3, EQ: 4, NE: 5 };
export const NOT_CC = { 0: 3, 1: 2, 2: 1, 3: 0, 4: 5, 5: 4 };
const VARIABLE = new Set([OP.ARRBUILD, OP.STRCAT, OP.SETOUT]); // size in the first argument
const JUMPS = new Set([OP.JMP, OP.BRCMP, OP.BRTST]);

export const IN = { TYPE: 0, MODE: 1, ADRAW: 2, NORMRAW: 3, SCALED: 4, INVALID: 5 };
export const OUT = {
  FLAGS: 0, MODE: 1, SPEED: 2, ACTUAL_SPEED: 3, TACH_COUNT: 4, TACH_LIMIT: 5, RUN_STATE: 6, TURN_RATIO: 7,
  REG_MODE: 8, OVERLOAD: 9, BLOCK_TACH_COUNT: 0xd, ROTATION_COUNT: 0xe,
};
export const SYS = {
  SOUND_PLAY_FILE: 0x09, SOUND_PLAY_TONE: 0x0a, SOUND_GET_STATE: 0x0b, DRAW_TEXT: 0x0d, DRAW_POINT: 0x0e, DRAW_LINE: 0x0f, DRAW_CIRCLE: 0x10, SET_SCREEN_MODE: 0x13,
  READ_BUTTON: 0x14, LS_WRITE: 0x15, LS_READ: 0x16, LS_CHECK_STATUS: 0x17, RANDOM: 0x18,
};
export const NOT_A_DS_ID = 0xffff;
const MAGIC = [0x4d, 0x69, 0x6e, 0x64, 0x73, 0x74, 0x6f, 0x72, 0x6d, 0x73, 0x4e, 0x58, 0x54, 0x00, 0x00, 0x05]; // 'MindstormsNXT\0' + 0x0005

const align = (n, a) => Math.ceil(n / a) * a;
const le = (v, size) => Array.from({ length: size }, (_, i) => (v >> (8 * i)) & 0xff);

// ------------------------------------------------------------------ builder

export class RxeBuilder {
  constructor() {
    this.toc = []; // { type, flags, desc, init?: bytes | () => bytes, sub?: true }
    this.staticSize = 0;
    this.arrays = []; // { tocId, init: number[] } in dope vector order (DV index = position + 1)
    this.consts = new Map();
    this.clumps = []; // { code: number[], fixups, labels, fireCount, dependents }
  }

  _alloc(size, alignment = size) {
    const off = align(this.staticSize, alignment);
    this.staticSize = off + size;
    return off;
  }

  /** A scalar dataspace item; `init` its default value. */
  scalar(type, init = 0) {
    const size = SIZE[type];
    const id = this.toc.length;
    this.toc.push({ type, flags: init ? 0 : 1, desc: this._alloc(size), init: init ? le(init, size) : null });
    return id;
  }

  /** A signed 32-bit constant, shared by value. */
  const(v) {
    v = Math.trunc(v) | 0;
    if (!this.consts.has(v)) this.consts.set(v, this.scalar(TC.SLONG, v));
    return this.consts.get(v);
  }

  /** An array of unsigned bytes (a string when it ends with a 0). */
  bytes(init = []) {
    const id = this.toc.length;
    const dv = this.arrays.length + 1;
    this.arrays.push({ tocId: id, init: [...init] });
    this.toc.push({ type: TC.ARRAY, flags: 0, desc: this._alloc(2), init: le(dv, 2) });
    this.toc.push({ type: TC.UBYTE, flags: 0, desc: 0, sub: true });
    return id;
  }

  string(text = '') {
    return this.bytes([...String(text)].map((ch) => (ch.charCodeAt(0) < 128 ? ch.charCodeAt(0) : 63)).concat(0));
  }

  /**
   * A cluster laid out like a C struct (syscall parameters are read that way).
   * fields: TC type numbers, 'bytes' (byte array / string), or arrays of TC types (a nested cluster).
   * Returns { id, f: [ids of the fields] }.
   */
  cluster(fields) {
    const id = this.toc.length;
    this.toc.push({ type: TC.CLUSTER, flags: 0, desc: fields.length });
    const f = fields.map((t) => {
      if (t === 'bytes') return this.bytes();
      if (Array.isArray(t)) return this.cluster(t).id;
      return this.scalar(t);
    });
    return { id, f };
  }

  // ---- code

  clump({ fireCount = 0 } = {}) {
    const c = { code: [], fixups: [], labels: new Map(), fireCount, dependents: [], index: this.clumps.length };
    this.clumps.push(c);
    return new ClumpWriter(this, c);
  }

  /** The finished file. */
  build() {
    // static defaults in table order; dynamic defaults: the dope vector array, then array data
    const stat = [];
    for (const r of this.toc) if (!r.sub && r.type !== TC.CLUSTER && !(r.flags & 1) && r.init) stat.push(...r.init);
    const staticSize = align(this.staticSize, 4);
    const nDv = this.arrays.length + 1;
    const dvaSize = nDv * 10;
    let off = staticSize + align(dvaSize, 4);
    let end = staticSize + dvaSize; // the stream isn't padded at its end
    const data = [];
    const dvs = [[staticSize, 10, nDv, 0xffff, 0xffff]];
    const order = [];
    for (const a of this.arrays) {
      if (!a.init.length) {
        dvs.push([0xffff, 1, 0, 0xffff, 0xffff]);
        continue;
      }
      dvs.push([off, 1, a.init.length, 0xffff, 0xffff]);
      order.push(dvs.length - 1);
      data.push({ off, init: a.init });
      end = off + a.init.length;
      off = align(end, 4);
    }
    // the memory manager's list: arrays with data by offset, then the empty ones
    for (let i = 1; i < nDv; i++) if (dvs[i][0] === 0xffff) order.push(i);
    order.forEach((dv, i) => (dvs[dv][4] = order[i + 1] ?? 0xffff));
    const dyn = new Array(end - staticSize).fill(0);
    dvs.forEach((dv, i) => dv.forEach((w, j) => dyn.splice(i * 10 + j * 2, 2, ...le(w, 2))));
    for (const d of data) dyn.splice(d.off - staticSize, d.init.length, ...d.init);

    const tocBytes = this.toc.flatMap((r) => [r.type, r.flags, ...le(r.desc, 2)]);
    const defaults = [...stat, ...dyn];
    const words = [];
    const records = [];
    const deps = [];
    for (const c of this.clumps) {
      records.push(c.fireCount, c.dependents.length, ...le(words.length, 2));
      deps.push(...c.dependents);
      for (const fx of c.fixups) {
        const target = c.labels.get(fx.label);
        if (target == null) throw new Error(`label ${fx.label} not placed`);
        c.code[fx.at] = (target - fx.from) & 0xffff;
      }
      words.push(...c.code);
    }
    const pad = (a) => (a.length % 2 ? [...a, 0xff] : a);
    const header = [
      ...MAGIC,
      ...[this.toc.length, staticSize + dyn.length, staticSize, defaults.length, stat.length, dyn.length,
        order[0] ?? 0, order[order.length - 1] ?? 0, staticSize].flatMap((w) => le(w, 2)),
      ...le(this.clumps.length, 2),
      ...le(words.length, 2),
    ];
    const out = [...header, ...pad([...tocBytes, ...defaults]), ...pad([...records, ...deps]), ...words.flatMap((w) => le(w, 2))];
    if (this.toc.length > 16383) throw new Error('program too big');
    if (staticSize + dyn.length + this.clumps.length * 15 > 32000) throw new Error('program too big');
    return Uint8Array.from(out);
  }
}

class ClumpWriter {
  constructor(b, c) {
    this.b = b;
    this.c = c;
    this._n = 0;
  }
  get index() {
    return this.c.index;
  }
  label() {
    return `L${this.c.index}_${this._n++}`;
  }
  place(label) {
    this.c.labels.set(label, this.c.code.length);
  }
  /** One instruction. args: numbers (item ids or immediates) or { label } for jump offsets. */
  op(opcode, args = [], cc = 0) {
    const from = this.c.code.length;
    const variable = VARIABLE.has(opcode);
    const size = (args.length + 1 + (variable ? 1 : 0)) * 2;
    if (!variable && size >= 14) throw new Error('instruction too long');
    this.c.code.push(opcode | (((variable ? 0xe : size) << 4) | cc) << 8);
    if (variable) this.c.code.push(size);
    for (const a of args) {
      if (typeof a === 'object') {
        this.c.fixups.push({ at: this.c.code.length, from, label: a.label });
        this.c.code.push(0);
      } else this.c.code.push(a & 0xffff);
    }
  }
  jmp(label) {
    this.op(OP.JMP, [{ label }]);
  }
  brcmp(cc, label, a, b) {
    this.op(OP.BRCMP, [{ label }, a, b], cc);
  }
  brtst(cc, label, a) {
    this.op(OP.BRTST, [{ label }, a], cc);
  }
  /** Finish and start dependent clumps (writers), or end. */
  finish(dependents = []) {
    this.c.dependents = dependents.map((w) => w.index);
    if (dependents.length) this.op(OP.FINCLUMP, [0, dependents.length - 1]);
    else this.op(OP.FINCLUMP, [0xffff, 0xffff]);
  }
}

// ------------------------------------------------------------------ virtual machine

/** Parse a file; throws on anything the format doesn't allow. */
export function parseRxe(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 38 || MAGIC.some((v, i) => b[i] !== v)) throw new Error('not an NXT program');
  const w = (o) => dv.getUint16(o, true);
  const h = {
    count: w(16), initSize: w(18), staticSize: w(20), defaultSize: w(22), dynOffset: w(24), dynSize: w(26),
    mmHead: w(28), mmTail: w(30), dvOffset: w(32), clumps: w(34), codeWords: w(36),
  };
  let p = 38;
  const toc = [];
  for (let i = 0; i < h.count; i++, p += 4) toc.push({ type: b[p], flags: b[p + 1], desc: w(p + 2) });
  const defaults = b.subarray(p, p + h.defaultSize);
  p = align(p + h.defaultSize, 2);
  const clumps = [];
  for (let i = 0; i < h.clumps; i++, p += 4) clumps.push({ fireCount: b[p], depCount: b[p + 1], start: w(p + 2) });
  for (const c of clumps) {
    c.dependents = [...b.subarray(p, p + c.depCount)];
    p += c.depCount;
  }
  p = align(p, 2);
  const code = Array.from({ length: h.codeWords }, (_, i) => w(p + i * 2));
  if (p + h.codeWords * 2 > b.length) throw new Error('truncated program');
  return { h, toc, defaults, clumps, code };
}

/** Which table entries are array sub-types (not addressable) and the children of each cluster. */
function shapeToc(toc) {
  const sub = new Set();
  const children = new Map();
  // returns the index after the type starting at i
  const walk = (i, inArray) => {
    const r = toc[i];
    if (inArray) sub.add(i);
    if (r.type === TC.ARRAY) return walk(i + 1, true);
    if (r.type === TC.CLUSTER) {
      const kids = [];
      let j = i + 1;
      for (let k = 0; k < r.desc; k++) {
        kids.push(j);
        j = walk(j, inArray);
      }
      children.set(i, kids);
      return j;
    }
    return i + 1;
  };
  for (let i = 0; i < toc.length; ) i = walk(i, false);
  return { sub, children };
}

/**
 * Runs a parsed program. io: {
 *   tick(): ms, setOut(port, prop, value), getOut(port, prop), setIn(port, prop, value), getIn(port, prop),
 *   syscall(id, args: { get(i), set(i, v), bytes(i), setBytes(i, arr) }) }
 */
export class RxeVm {
  constructor(bytes, io) {
    this.p = parseRxe(bytes);
    this.io = io;
    const { h, toc, defaults } = this.p;
    Object.assign(this, shapeToc(toc));
    this.mem = new DataView(new ArrayBuffer(Math.max(h.staticSize, 4)));
    // static defaults, in table order
    let d = 0;
    for (let i = 0; i < toc.length; i++) {
      const r = toc[i];
      if (this.sub.has(i) || r.type === TC.CLUSTER || r.type === TC.VOID) continue;
      const size = r.type === TC.ARRAY ? 2 : SIZE[r.type];
      if (r.desc + size > h.staticSize) throw new Error(`item ${i} outside the static dataspace`);
      if (r.type !== TC.ARRAY && r.flags & 1) continue;
      for (let k = 0; k < size; k++) this.mem.setUint8(r.desc + k, defaults[d++]);
    }
    if (d !== h.dynOffset) throw new Error(`static defaults: read ${d}, header says ${h.dynOffset}`);
    // dope vectors → arrays
    const dyn = defaults.subarray(h.dynOffset);
    const dw = (o) => dyn[o] | (dyn[o + 1] << 8);
    const dva = h.dvOffset - h.staticSize;
    if (dw(dva) !== h.dvOffset || dw(dva + 2) !== 10) throw new Error('bad root dope vector');
    const n = dw(dva + 4);
    this.arrays = [null];
    for (let i = 1; i < n; i++) {
      const o = dw(dva + i * 10);
      const count = dw(dva + i * 10 + 4);
      this.arrays.push(count ? Array.from(dyn.subarray(o - h.staticSize, o - h.staticSize + count)) : []);
    }
    this.clumps = this.p.clumps.map((c, i) => ({ ...c, i, pc: c.start, fire: c.fireCount, ready: c.fireCount === 0, done: false }));
    this.finished = false;
  }

  _arr(id) {
    if (this.p.toc[id].type !== TC.ARRAY) throw new Error(`item ${id} is not an array`);
    const a = this.arrays[this.mem.getUint16(this.p.toc[id].desc, true)];
    if (!a) throw new Error(`array ${id}: no dope vector`);
    return a;
  }
  _setArr(id, v) {
    this.arrays[this.mem.getUint16(this.p.toc[id].desc, true)] = v;
  }
  get(id) {
    const r = this.p.toc[id];
    if (!r || this.sub.has(id)) throw new Error(`bad item ${id}`);
    const m = this.mem;
    switch (r.type) {
      case TC.UBYTE: return m.getUint8(r.desc);
      case TC.SBYTE: return m.getInt8(r.desc);
      case TC.UWORD: return m.getUint16(r.desc, true);
      case TC.SWORD: return m.getInt16(r.desc, true);
      case TC.ULONG: return m.getUint32(r.desc, true);
      case TC.SLONG: return m.getInt32(r.desc, true);
      default: throw new Error(`item ${id} is not a scalar`);
    }
  }
  set(id, v) {
    const r = this.p.toc[id];
    if (!r || this.sub.has(id)) throw new Error(`bad item ${id}`);
    v = Math.trunc(v);
    const m = this.mem;
    switch (r.type) {
      case TC.UBYTE: case TC.SBYTE: return m.setUint8(r.desc, v & 0xff);
      case TC.UWORD: case TC.SWORD: return m.setUint16(r.desc, v & 0xffff, true);
      case TC.ULONG: case TC.SLONG: return m.setUint32(r.desc, v >>> 0, true);
      default: throw new Error(`item ${id} is not a scalar`);
    }
  }
  /** A string item as JS text (without the closing 0). */
  text(id) {
    const a = this._arr(id);
    return String.fromCharCode(...a.slice(0, a.indexOf(0) < 0 ? a.length : a.indexOf(0)));
  }

  /** Run up to `budget` instructions, round robin over ready clumps. Returns false once the program has ended. */
  run(budget = 1000) {
    while (budget > 0 && !this.finished) {
      const ready = this.clumps.filter((c) => c.ready && !c.done && !(c.sleepUntil > this.io.tick()));
      if (!ready.length) {
        if (!this.clumps.some((c) => c.ready && !c.done)) this.finished = true;
        return !this.finished;
      }
      for (const c of ready) {
        for (let k = 0; k < 20 && budget > 0 && c.ready && !c.done && !this.finished; k++, budget--) this._step(c);
      }
    }
    return !this.finished;
  }

  _step(c) {
    const code = this.p.code;
    const w0 = code[c.pc];
    if (w0 == null) throw new Error(`clump ${c.i}: ran past the code`);
    if (w0 & 0x0800) throw new Error('short instructions are not supported by this VM');
    const opcode = w0 & 0xff;
    const cc = (w0 >> 8) & 7;
    let size = (w0 >> 12) & 0xf;
    let a = c.pc + 1;
    if (size === 0xe) {
      size = code[a];
      a++;
    }
    if (size < 2 || size % 2) throw new Error(`bad instruction size at ${c.pc}`);
    const words = size / 2;
    const args = code.slice(VARIABLE.has(opcode) ? c.pc + 2 : c.pc + 1, c.pc + words);
    let next = c.pc + words;
    const s = (v) => (v << 16) >> 16; // signed immediate
    const cmp = (x, y) => [x < y, x > y, x <= y, x >= y, x === y, x !== y][cc];
    switch (opcode) {
      case OP.ADD: this.set(args[0], this.get(args[1]) + this.get(args[2])); break;
      case OP.SUB: this.set(args[0], this.get(args[1]) - this.get(args[2])); break;
      case OP.NEG: this.set(args[0], -this.get(args[1])); break;
      case OP.MUL: this.set(args[0], Math.imul(this.get(args[1]), this.get(args[2]))); break;
      case OP.DIV: { const y = this.get(args[2]); this.set(args[0], y ? Math.trunc(this.get(args[1]) / y) : 0); break; }
      case OP.MOD: { const x = this.get(args[1]); const y = this.get(args[2]); this.set(args[0], y ? x % y : x); break; }
      case OP.AND: this.set(args[0], this.get(args[1]) & this.get(args[2])); break;
      case OP.OR: this.set(args[0], this.get(args[1]) | this.get(args[2])); break;
      case OP.XOR: this.set(args[0], this.get(args[1]) ^ this.get(args[2])); break;
      case OP.NOT: this.set(args[0], this.get(args[1]) ? 0 : 1); break;
      case OP.CMP: this.set(args[0], cmp(this.get(args[1]), this.get(args[2])) ? 1 : 0); break;
      case OP.TST: this.set(args[0], cmp(this.get(args[1]), 0) ? 1 : 0); break;
      case OP.MOV:
        if (this.p.toc[args[0]].type === TC.ARRAY) this._setArr(args[0], [...this._arr(args[1])]);
        else this.set(args[0], this.get(args[1]));
        break;
      case OP.SET: this.set(args[0], args[1]); break;
      case OP.ARRSIZE: this.set(args[0], this._arr(args[1]).length); break;
      case OP.INDEX: {
        const a = this._arr(args[1]);
        const i = args[2] === NOT_A_DS_ID ? 0 : this.get(args[2]);
        this.set(args[0], a[i] ?? 0);
        break;
      }
      case OP.NUMTOSTRING: this._setArr(args[0], [...String(this.get(args[1]))].map((ch) => ch.charCodeAt(0)).concat(0)); break;
      case OP.STRCAT: {
        // the firmware resizes the destination before copying: it can't be one of the sources
        if (args.slice(1).includes(args[0])) throw new Error('STRCAT into one of its own sources');
        const out = [];
        for (const id of args.slice(1)) {
          const t = this._arr(id);
          out.push(...t.slice(0, t.length && t[t.length - 1] === 0 ? -1 : undefined));
        }
        this._setArr(args[0], out.concat(0));
        break;
      }
      case OP.JMP: next = c.pc + s(args[0]); break;
      case OP.BRCMP: if (cmp(this.get(args[1]), this.get(args[2]))) next = c.pc + s(args[0]); break;
      case OP.BRTST: if (cmp(this.get(args[1]), 0)) next = c.pc + s(args[0]); break;
      case OP.STOP:
        if (args[0] === NOT_A_DS_ID || this.get(args[0])) this.finished = true;
        break;
      case OP.FINCLUMP: {
        c.done = true;
        c.ready = false;
        if (s(args[0]) >= 0) for (let k = args[0]; k <= args[1]; k++) this._schedule(c.dependents[k]);
        // a clump can be scheduled again later: reset it
        c.pc = c.start;
        return;
      }
      case OP.FINCLUMPIMMED: c.done = true; c.ready = false; c.pc = c.start; this._schedule(args[0]); return;
      case OP.SETOUT: {
        const ports = this.p.toc[args[0]].type === TC.ARRAY ? this._arr(args[0]) : [this.get(args[0])];
        for (const port of ports) for (let k = 1; k + 1 < args.length; k += 2) this.io.setOut(port, args[k], this.get(args[k + 1]));
        break;
      }
      case OP.GETOUT: this.set(args[0], this.io.getOut(this.get(args[1]), args[2])); break;
      case OP.SETIN: this.io.setIn(this.get(args[1]), args[2], this.get(args[0])); break;
      case OP.GETIN: this.set(args[0], this.io.getIn(this.get(args[1]), args[2])); break;
      case OP.GETTICK: this.set(args[0], this.io.tick()); break;
      case OP.SYSCALL: {
        const kids = this.children.get(args[1]);
        if (!kids) throw new Error('syscall parameters must be a cluster');
        const vm = this;
        this.io.syscall(args[0], {
          get: (i) => (vm.children.has(kids[i]) ? vm.children.get(kids[i]).map((k) => vm.get(k)) : vm.get(kids[i])),
          set: (i, v) => vm.set(kids[i], v),
          bytes: (i) => [...vm._arr(kids[i])],
          text: (i) => vm.text(kids[i]),
          setBytes: (i, v) => vm._setArr(kids[i], [...v]),
        });
        break;
      }
      default:
        throw new Error(`opcode 0x${opcode.toString(16)} not supported by this VM`);
    }
    c.pc = next;
  }

  _schedule(i) {
    const c = this.clumps[i];
    if (!c) throw new Error(`no clump ${i}`);
    if (c.fire > 0) c.fire--;
    if (c.fire === 0) {
      c.ready = true;
      c.done = false;
      c.fire = c.fireCount;
    }
  }
}
