// Blocks → an NXT program file (.rxe) that runs on the brick by itself: the child uploads it,
// unplugs the phone and starts it from the NXT menu (My Files → Software files).
//
// The NXT has integers only. Numbers keep a scale: 1 (whole numbers: powers, sensor values,
// degrees) or 1000 (thousandths: seconds as milliseconds, the timer, variables, results of a
// division), so "wait 0.5 s", "timer > 2.5" and "speed × 0.9" work. Constants are folded at
// compile time with full precision.
//
// Units follow the JavaScript runtime (stores/program.js), so a program means the same here:
// power −100..100, seconds, wheel turns, degrees, distance in cm (255 = nothing), NXT color numbers.
// Blocks the brick can't run are collected in `unsupported`; the program is still built without them.
import * as Blockly from 'blockly/core';
import { noteToHz } from '@/lib/music.js';
import { brickName } from '@/lib/names.js';
import { RxeBuilder, TC, OP, CC, NOT_CC, IN, OUT, SYS } from '@/lib/rxe.js';
import './blocks.js'; // block definitions
import { pictureShapes, SCREEN } from '@/lib/lcd.js';

const DEFAULTS = { left: 1, right: 2, dirLeft: 1, dirRight: 1, wheel: 5.6, axle: 11.5, actionMotor: null, lightThreshold: 50, car: false };

// sensor type and mode per kind (firmware's input properties)
const SENSOR = {
  touch: { type: 0x01, mode: 0x20 },
  lightActive: { type: 0x05, mode: 0x80 },
  lightAmbient: { type: 0x06, mode: 0x80 },
  soundDb: { type: 0x07, mode: 0x80 },
  colorFull: { type: 0x0d, mode: 0x00 },
  ultrasonic: { type: 0x0b, mode: 0x00 },
};
const SENSOR_OF = { nxt_touch: 'touch', nxt_distance: 'ultrasonic', nxt_on_line: 'lightActive', nxt_sound_level: 'soundDb', nxt_color_is: 'colorFull' };
const sensorOf = (b) => (b.type === 'nxt_light' ? (b.getFieldValue('LED') === 'lightAmbient' ? 'lightAmbient' : 'lightActive') : SENSOR_OF[b.type]);

// MOTORON | BRAKE | REGULATED: without REGULATED the firmware ignores REG_MODE (speed regulation)
const MODE_ON_BRAKE = 0x07;
const RUNNING = 0x20;
const UPDATE = 0x07; // mode | speed | tacho limit
const RESET_ROTATION = 0x40;

const CMP_OPS = { EQ: CC.EQ, NEQ: CC.NE, LT: CC.LT, LTE: CC.LE, GT: CC.GT, GTE: CC.GE };
const K = (v) => ({ k: 'const', v });
const isConst = (x) => x.k === 'const';

class Compiler {
  constructor(ctx) {
    this.ctx = ctx;
    this.b = new RxeBuilder();
    this.unsupported = new Set();
    this.vars = new Map();
    this.sensors = new Map(); // port → kind
    this.loops = [];
    this.inlining = [];
  }

  // ---- data helpers
  temp() {
    return this.b.scalar(TC.SLONG);
  }
  /** A syscall's parameter cluster, one per clump: parallel start hats must not share them
   *  (the firmware switches clumps between instructions). */
  per(name, make) {
    const cache = (this.w._clusters ??= {});
    return (cache[name] ??= make());
  }
  /** t = x * k / 1000 without the x * k overflow (x, k: items). */
  mulDiv1000(t, x, k) {
    const r = this.temp();
    this.w.op(OP.DIV, [t, x, this.k(1000)]);
    this.w.op(OP.MOD, [r, x, this.k(1000)]);
    this.w.op(OP.MUL, [t, t, k]);
    this.w.op(OP.MUL, [r, r, k]);
    this.w.op(OP.DIV, [r, r, this.k(1000)]);
    this.w.op(OP.ADD, [t, t, r]);
  }
  /** t = x * 1000 / d without the x * 1000 overflow (x, d: items). */
  div1000(t, x, d) {
    const r = this.temp();
    this.w.op(OP.MOD, [r, x, d]);
    this.w.op(OP.DIV, [t, x, d]);
    this.w.op(OP.MUL, [t, t, this.k(1000)]);
    this.w.op(OP.MUL, [r, r, this.k(1000)]);
    this.w.op(OP.DIV, [r, r, d]);
    this.w.op(OP.ADD, [t, t, r]);
  }
  k(v) {
    return this.b.const(v);
  }
  /** The value as a dataspace item at `scale` (1 or 1000). */
  at(x, scale) {
    if (isConst(x)) return this.k(Math.round(x.v * scale));
    if (x.scale === scale) return x.id;
    const t = this.temp();
    if (x.scale > scale) this.w.op(OP.DIV, [t, x.id, this.k(x.scale / scale)]);
    else this.w.op(OP.MUL, [t, x.id, this.k(scale / x.scale)]);
    return t;
  }
  item(id, scale = 1) {
    return { k: 'item', id, scale };
  }
  op2(opcode, a, b, scale) {
    const t = this.temp();
    this.w.op(opcode, [t, this.at(a, scale), this.at(b, scale)]);
    return this.item(t, scale);
  }
  clamp(id, lo, hi) {
    const t = this.temp();
    const ok = this.w.label();
    const low = this.w.label();
    this.w.op(OP.MOV, [t, id]);
    this.w.brcmp(CC.LE, low, t, this.k(hi));
    this.w.op(OP.MOV, [t, this.k(hi)]);
    this.w.place(low);
    this.w.brcmp(CC.GE, ok, t, this.k(lo));
    this.w.op(OP.MOV, [t, this.k(lo)]);
    this.w.place(ok);
    return t;
  }
  abs(id) {
    const t = this.temp();
    const ok = this.w.label();
    this.w.op(OP.MOV, [t, id]);
    this.w.brcmp(CC.GE, ok, t, this.k(0));
    this.w.op(OP.NEG, [t, t]);
    this.w.place(ok);
    return t;
  }
  tick() {
    const t = this.temp();
    this.w.op(OP.GETTICK, [t]);
    return t;
  }
  sleepMs(msId) {
    const start = this.tick();
    const loop = this.w.label();
    this.w.place(loop);
    const now = this.tick();
    this.w.op(OP.SUB, [now, now, start]);
    this.w.brcmp(CC.LT, loop, now, msId);
  }

  // ---- expressions: { k: 'const', v } | { k: 'item', id, scale }
  input(b, name, fallback = 0) {
    const t = b.getInputTargetBlock(name);
    return t ? this.expr(t) : K(fallback);
  }

  expr(b) {
    if (!b.isEnabled()) return K(0);
    const f = (n) => b.getFieldValue(n);
    switch (b.type) {
      case 'math_number': return K(Number(f('NUM')) || 0);
      case 'logic_boolean': return K(f('BOOL') === 'TRUE' ? 1 : 0);
      case 'variables_get': return this.item(this.variable(f('VAR')), 1000);
      case 'math_arithmetic': return this.arith(f('OP'), this.input(b, 'A'), this.input(b, 'B'));
      case 'math_modulo': {
        const a = this.input(b, 'DIVIDEND');
        const c = this.input(b, 'DIVISOR');
        if (isConst(a) && isConst(c)) return K(c.v ? a.v % c.v : a.v);
        const s = Math.max(a.scale ?? 1, c.scale ?? 1);
        return this.op2(OP.MOD, a, c, s);
      }
      case 'math_single': return this.single(b, f('OP'), this.input(b, 'NUM'));
      case 'math_round': {
        const x = this.input(b, 'NUM');
        if (isConst(x)) return K({ ROUND: Math.round, ROUNDUP: Math.ceil, ROUNDDOWN: Math.floor }[f('OP')](x.v));
        if (x.scale === 1) return x;
        const t = this.temp();
        const half = { ROUND: 500, ROUNDUP: 999, ROUNDDOWN: 0 }[f('OP')];
        // floor division for any sign: take away the floor remainder ((t % 1000 + 1000) % 1000) first
        const m = this.temp();
        this.w.op(OP.ADD, [t, x.id, this.k(half)]);
        this.w.op(OP.MOD, [m, t, this.k(1000)]);
        this.w.op(OP.ADD, [m, m, this.k(1000)]);
        this.w.op(OP.MOD, [m, m, this.k(1000)]);
        this.w.op(OP.SUB, [t, t, m]);
        this.w.op(OP.DIV, [t, t, this.k(1000)]);
        return this.item(t, 1);
      }
      case 'math_constrain': {
        const x = this.input(b, 'VALUE', 0);
        const lo = this.input(b, 'LOW', 0);
        const hi = this.input(b, 'HIGH', 100);
        if (isConst(lo) && isConst(hi)) {
          if (isConst(x)) return K(Math.min(hi.v, Math.max(lo.v, x.v)));
          const s = x.scale;
          return this.item(this.clamp(this.at(x, s), Math.round(lo.v * s), Math.round(hi.v * s)), s);
        }
        this.unsupported.add(b.type);
        return x;
      }
      case 'math_random_int': {
        const lo = this.at(this.input(b, 'FROM', 1), 1);
        const hi = this.at(this.input(b, 'TO', 100), 1);
        const p = this.b.cluster([TC.SWORD]);
        const t = this.temp();
        const span = this.temp();
        this.w.op(OP.SYSCALL, [SYS.RANDOM, p.id]);
        this.w.op(OP.MOV, [t, p.f[0]]);
        this.w.op(OP.SUB, [span, hi, lo]);
        this.w.op(OP.ADD, [span, span, this.k(1)]);
        const r = this.abs(t);
        this.w.op(OP.MOD, [r, r, span]);
        this.w.op(OP.ADD, [r, r, lo]);
        return this.item(r, 1);
      }
      case 'math_number_property': {
        const x = this.input(b, 'NUMBER_TO_CHECK');
        const prop = f('PROPERTY');
        const t = this.temp();
        const xs = () => this.at(x, x.scale ?? 1);
        if (prop === 'POSITIVE') this.w.op(OP.CMP, [t, xs(), this.k(0)], CC.GT);
        else if (prop === 'NEGATIVE') this.w.op(OP.CMP, [t, xs(), this.k(0)], CC.LT);
        else if (prop === 'EVEN' || prop === 'ODD' || prop === 'DIVISIBLE_BY') {
          const d = prop === 'DIVISIBLE_BY' ? this.at(this.input(b, 'DIVISOR', 1), 1) : this.k(2);
          this.w.op(OP.MOD, [t, this.at(x, 1), d]);
          this.w.op(OP.CMP, [t, t, this.k(0)], prop === 'ODD' ? CC.NE : CC.EQ);
        } else {
          this.unsupported.add(`${b.type}:${prop}`);
          return K(0);
        }
        return this.item(t, 1);
      }
      case 'logic_compare': {
        const a = this.input(b, 'A');
        const c = this.input(b, 'B');
        const cc = CMP_OPS[f('OP')];
        if (isConst(a) && isConst(c)) return K([a.v < c.v, a.v > c.v, a.v <= c.v, a.v >= c.v, a.v === c.v, a.v !== c.v][cc] ? 1 : 0);
        const s = Math.max(a.scale ?? 1, c.scale ?? 1);
        const t = this.temp();
        this.w.op(OP.CMP, [t, this.at(a, s), this.at(c, s)], cc);
        return this.item(t, 1);
      }
      case 'logic_operation':
      case 'logic_negate': {
        // through branches, so "and"/"or" stop early like everywhere else
        const t = this.temp();
        const no = this.w.label();
        this.w.op(OP.MOV, [t, this.k(0)]);
        this.cond(b, no, false);
        this.w.op(OP.MOV, [t, this.k(1)]);
        this.w.place(no);
        return this.item(t, 1);
      }
      case 'nxt_touch': case 'nxt_light': case 'nxt_sound_level': return this.item(this.readSensor(b), 1);
      case 'nxt_on_line': {
        const v = this.readSensor(b);
        const t = this.temp();
        this.w.op(OP.CMP, [t, v, this.k(Math.round(this.ctx.lightThreshold))], CC.LT);
        return this.item(t, 1);
      }
      case 'nxt_color_is': {
        const v = this.readSensor(b);
        const t = this.temp();
        this.w.op(OP.CMP, [t, v, this.k(Number(f('COLOR')) || 0)], CC.EQ);
        return this.item(t, 1);
      }
      case 'nxt_distance': return this.item(this.ultrasonic(b), 1);
      case 'nxt_motor_degrees': {
        const t = this.temp();
        this.w.op(OP.GETOUT, [t, this.k(Number(f('PORT'))), OUT.ROTATION_COUNT]);
        return this.item(t, 1);
      }
      case 'nxt_timer': {
        const t = this.tick();
        this.w.op(OP.SUB, [t, t, this.timerStart]);
        return this.item(t, 1000);
      }
      case 'procedures_callreturn': return this.call(b, true);
      default:
        this.unsupported.add(b.type);
        return K(0);
    }
  }

  arith(op, a, c) {
    if (isConst(a) && isConst(c)) {
      const v = { ADD: a.v + c.v, MINUS: a.v - c.v, MULTIPLY: a.v * c.v, DIVIDE: c.v ? a.v / c.v : 0, POWER: a.v ** c.v }[op];
      return K(Number.isFinite(v) ? v : 0);
    }
    if (op === 'ADD' || op === 'MINUS') {
      const s = Math.max(a.scale ?? 1, c.scale ?? 1);
      return this.op2(op === 'ADD' ? OP.ADD : OP.SUB, a, c, s);
    }
    if (op === 'MULTIPLY') {
      if (isConst(a)) [a, c] = [c, a];
      if (isConst(c)) {
        const t = this.temp();
        if (Number.isInteger(c.v)) {
          this.w.op(OP.MUL, [t, a.id, this.k(c.v)]);
          return this.item(t, a.scale);
        }
        this.mulDiv1000(t, this.at(a, 1000), this.k(Math.round(c.v * 1000)));
        return this.item(t, 1000);
      }
      const t = this.temp();
      if (a.scale === 1000 && c.scale === 1000) {
        this.mulDiv1000(t, a.id, c.id);
        return this.item(t, 1000);
      }
      this.w.op(OP.MUL, [t, a.id, c.id]);
      return this.item(t, a.scale * c.scale);
    }
    if (op === 'DIVIDE') {
      const t = this.temp();
      if (isConst(c)) {
        if (!c.v) return K(0);
        if (Number.isInteger(c.v)) this.w.op(OP.DIV, [t, this.at(a, 1000), this.k(c.v)]);
        else this.div1000(t, this.at(a, 1000), this.k(Math.round(c.v * 1000)));
        return this.item(t, 1000);
      }
      if (c.scale === 1000) {
        // a zero divisor: 0, like the constant case (the firmware's own answer isn't defined here)
        const ok = this.w.label();
        const end = this.w.label();
        this.w.brtst(CC.NE, ok, c.id);
        this.w.op(OP.MOV, [t, this.k(0)]);
        this.w.jmp(end);
        this.w.place(ok);
        this.div1000(t, this.at(a, 1000), c.id);
        this.w.place(end);
      } else this.w.op(OP.DIV, [t, this.at(a, 1000), c.id]);
      return this.item(t, 1000);
    }
    if (op === 'POWER' && isConst(c) && Number.isInteger(c.v) && c.v >= 0 && c.v <= 4) {
      let r = K(1);
      for (let i = 0; i < c.v; i++) r = this.arith('MULTIPLY', r, a);
      return r;
    }
    this.unsupported.add(`math_arithmetic:${op}`);
    return K(0);
  }

  single(b, op, x) {
    if (isConst(x)) {
      const fn = { ROOT: Math.sqrt, ABS: Math.abs, NEG: (v) => -v, LN: Math.log, LOG10: Math.log10, EXP: Math.exp, POW10: (v) => 10 ** v }[op];
      const v = fn ? fn(x.v) : 0;
      return K(Number.isFinite(v) ? v : 0);
    }
    if (op === 'ABS') return this.item(this.abs(x.id), x.scale);
    if (op === 'NEG') {
      const t = this.temp();
      this.w.op(OP.NEG, [t, x.id]);
      return this.item(t, x.scale);
    }
    this.unsupported.add(`${b.type}:${op}`);
    return K(0);
  }

  /** Jump to `label` when the condition block is `jumpIf` (true/false). */
  cond(b, label, jumpIf) {
    if (!b) {
      if (!jumpIf) this.w.jmp(label);
      return;
    }
    if (b.type === 'logic_negate') return this.cond(b.getInputTargetBlock('BOOL'), label, !jumpIf);
    if (b.type === 'logic_operation') {
      const and = b.getFieldValue('OP') === 'AND';
      const A = b.getInputTargetBlock('A');
      const B = b.getInputTargetBlock('B');
      if (and !== jumpIf) {
        // and→false / or→true: either side decides alone
        this.cond(A, label, jumpIf);
        this.cond(B, label, jumpIf);
      } else {
        const skip = this.w.label();
        this.cond(A, skip, !jumpIf);
        this.cond(B, label, jumpIf);
        this.w.place(skip);
      }
      return;
    }
    if (b.type === 'logic_compare') {
      const a = this.input(b, 'A');
      const c = this.input(b, 'B');
      let cc = CMP_OPS[b.getFieldValue('OP')];
      if (!(isConst(a) && isConst(c))) {
        const s = Math.max(a.scale ?? 1, c.scale ?? 1);
        if (!jumpIf) cc = NOT_CC[cc];
        this.w.brcmp(cc, label, this.at(a, s), this.at(c, s));
        return;
      }
    }
    const v = this.expr(b);
    if (isConst(v)) {
      if (!!v.v === jumpIf) this.w.jmp(label);
      return;
    }
    this.w.brtst(jumpIf ? CC.NE : CC.EQ, label, v.id);
  }

  variable(varId) {
    if (!this.vars.has(varId)) this.vars.set(varId, this.b.scalar(TC.SLONG));
    return this.vars.get(varId);
  }

  // ---- sensors
  readSensor(b) {
    const port = Number(b.getFieldValue('PORT'));
    const kind = sensorOf(b);
    if (this.sensors.get(port) !== kind) this.unsupported.add('sensorConflict');
    const t = this.temp();
    this.w.op(OP.GETIN, [t, this.k(port), IN.SCALED]);
    return t;
  }

  /** Distance in cm from the ultrasonic sensor (I2C register 0x42); 255 when it doesn't answer. */
  ultrasonic(b) {
    const port = Number(b.getFieldValue('PORT'));
    if (this.sensors.get(port) !== 'ultrasonic') this.unsupported.add('sensorConflict');
    const us = this.per('us', () => ({
      write: this.b.cluster([TC.SBYTE, TC.UBYTE, 'bytes', TC.UBYTE]),
      check: this.b.cluster([TC.SBYTE, TC.UBYTE, TC.UBYTE]),
      read: this.b.cluster([TC.SBYTE, TC.UBYTE, 'bytes', TC.UBYTE]),
      cmd: this.b.bytes([0x02, 0x42]),
    }));
    const { write, check, read, cmd } = us;
    const t = this.temp();
    const fail = this.w.label();
    const done = this.w.label();
    const wait = this.w.label();
    const p = this.k(port);
    // the port may be busy for a moment (another start hat reading it): try again a few times
    const tries = this.temp();
    const again = this.w.label();
    const sent = this.w.label();
    this.w.op(OP.MOV, [tries, this.k(0)]);
    this.w.place(again);
    this.w.op(OP.MOV, [write.f[1], p]);
    this.w.op(OP.MOV, [write.f[2], cmd]);
    this.w.op(OP.MOV, [write.f[3], this.k(1)]);
    this.w.op(OP.SYSCALL, [SYS.LS_WRITE, write.id]);
    this.w.brtst(CC.EQ, sent, write.f[0]);
    this.w.op(OP.ADD, [tries, tries, this.k(1)]);
    this.w.brcmp(CC.LT, again, tries, this.k(50));
    this.w.jmp(fail);
    this.w.place(sent);
    this.w.op(OP.MOV, [check.f[1], p]);
    this.w.place(wait);
    this.w.op(OP.SYSCALL, [SYS.LS_CHECK_STATUS, check.id]);
    this.w.brtst(CC.GT, wait, check.f[0]); // 32: still busy
    this.w.brtst(CC.LT, fail, check.f[0]);
    this.w.op(OP.MOV, [read.f[1], p]);
    this.w.op(OP.MOV, [read.f[3], this.k(1)]);
    this.w.op(OP.SYSCALL, [SYS.LS_READ, read.id]);
    this.w.brtst(CC.NE, fail, read.f[0]);
    const n = this.temp();
    this.w.op(OP.ARRSIZE, [n, read.f[2]]);
    this.w.brtst(CC.EQ, fail, n);
    this.w.op(OP.INDEX, [t, read.f[2], this.k(0)]);
    this.w.jmp(done);
    this.w.place(fail);
    this.w.op(OP.MOV, [t, this.k(255)]);
    this.w.place(done);
    return t;
  }

  // ---- motors
  /** Run a motor at speedId (−100..100) for limitId degrees (0 = no limit); speed 0 coasts. */
  motor(port, speedId, limitId = this.k(0)) {
    const p = this.k(port);
    const coast = this.w.label();
    const done = this.w.label();
    this.w.brtst(CC.EQ, coast, speedId);
    this.w.op(OP.SETOUT, [p, OUT.MODE, this.k(MODE_ON_BRAKE), OUT.REG_MODE, this.k(1), OUT.TURN_RATIO, this.k(0),
      OUT.RUN_STATE, this.k(RUNNING), OUT.SPEED, speedId, OUT.TACH_LIMIT, limitId, OUT.FLAGS, this.k(UPDATE)]);
    this.w.jmp(done);
    this.w.place(coast);
    this.coast(port);
    this.w.place(done);
  }
  coast(port) {
    const z = this.k(0);
    this.w.op(OP.SETOUT, [this.k(port), OUT.MODE, z, OUT.REG_MODE, z, OUT.RUN_STATE, z, OUT.SPEED, z, OUT.TACH_LIMIT, z, OUT.FLAGS, this.k(UPDATE)]);
  }
  /** Wait until the motors are idle (their turn by degrees is done) or `msId` passed. */
  waitIdle(ports, msId) {
    const start = this.tick();
    const loop = this.w.label();
    const done = this.w.label();
    const st = this.temp();
    this.w.place(loop);
    const now = this.tick();
    this.w.op(OP.SUB, [now, now, start]);
    this.w.brcmp(CC.GT, done, now, msId);
    for (const port of ports) {
      this.w.op(OP.GETOUT, [st, this.k(port), OUT.RUN_STATE]);
      this.w.brtst(CC.NE, loop, st);
    }
    this.w.place(done);
  }

  side(x, dir) {
    if (isConst(x)) return this.k(Math.max(-100, Math.min(100, Math.round(x.v))) * dir);
    let id = this.clamp(this.at(x, 1), -100, 100);
    if (dir < 0) {
      const t = this.temp();
      this.w.op(OP.NEG, [t, id]);
      id = t;
    }
    return id;
  }
  tracks(l, r) {
    const c = this.ctx;
    this.motor(c.left, this.side(l, c.dirLeft));
    if (c.right !== c.left) this.motor(c.right, this.side(r, c.dirRight));
  }
  stopWheels() {
    this.coast(this.ctx.left);
    if (this.ctx.right !== this.ctx.left) this.coast(this.ctx.right);
  }
  /** Turn the wheels by degId degrees (scale 1) with these side powers: a tank drive. */
  wheelDegrees(l, r, deg) {
    const c = this.ctx;
    const L = this.side(l, c.dirLeft);
    const R = this.side(r, c.dirRight);
    const d = this.temp();
    const skip = this.w.label();
    const pos = this.w.label();
    this.w.op(OP.MOV, [d, this.at(deg, 1)]);
    this.w.brtst(CC.EQ, skip, d);
    const Ls = this.temp();
    const Rs = this.temp();
    this.w.op(OP.MOV, [Ls, L]);
    this.w.op(OP.MOV, [Rs, R]);
    this.w.brtst(CC.GT, pos, d);
    this.w.op(OP.NEG, [d, d]);
    this.w.op(OP.NEG, [Ls, Ls]);
    this.w.op(OP.NEG, [Rs, Rs]);
    this.w.place(pos);
    this.motor(c.left, Ls, d);
    if (c.right !== c.left) this.motor(c.right, Rs, d);
    const ms = this.temp();
    this.w.op(OP.MUL, [ms, d, this.k(25)]);
    this.w.op(OP.ADD, [ms, ms, this.k(3000)]);
    this.waitIdle([c.left, c.right], ms);
    this.stopWheels();
    this.w.place(skip);
  }
  /** One motor by degrees; power's sign is ignored, the degrees' sign gives the direction. */
  rotate(port, degX, powX) {
    const d = this.temp();
    const skip = this.w.label();
    const pos = this.w.label();
    this.w.op(OP.MOV, [d, this.at(degX, 1)]);
    this.w.brtst(CC.EQ, skip, d);
    const s = this.abs(this.side(powX, 1));
    this.w.brtst(CC.GT, pos, d);
    this.w.op(OP.NEG, [d, d]);
    this.w.op(OP.NEG, [s, s]);
    this.w.place(pos);
    this.motor(port, s, d);
    const ms = this.temp();
    this.w.op(OP.MUL, [ms, d, this.k(20)]);
    this.w.op(OP.ADD, [ms, ms, this.k(2000)]);
    this.waitIdle([port], ms);
    this.w.place(skip);
  }

  tone(hzX, msX) {
    const p = this.per('tone', () => this.b.cluster([TC.SBYTE, TC.UWORD, TC.UWORD, TC.UBYTE, TC.UBYTE]));
    const ms = this.clamp(this.at(msX, 1), 1, 10000);
    this.w.op(OP.MOV, [p.f[1], this.clamp(this.at(hzX, 1), 200, 14000)]);
    this.w.op(OP.MOV, [p.f[2], ms]);
    this.w.op(OP.MOV, [p.f[4], this.k(3)]);
    this.w.op(OP.SYSCALL, [SYS.SOUND_PLAY_TONE, p.id]);
    this.sleepMs(ms);
  }

  // ---- text on the screen
  /** A string item for a text or number input. */
  text(b) {
    if (!b) return this.b.string('');
    if (b.type === 'text') return this.b.string(b.getFieldValue('TEXT'));
    if (b.type === 'text_join') {
      const parts = [];
      for (let i = 0; b.getInput(`ADD${i}`); i++) parts.push(this.text(b.getInputTargetBlock(`ADD${i}`)));
      if (!parts.length) return this.b.string('');
      const out = this.b.bytes();
      this.w.op(OP.STRCAT, [out, ...parts]);
      return out;
    }
    return this.numText(this.expr(b));
  }
  /** A number as text; thousandths shown with up to 2 decimals. */
  numText(x) {
    if (isConst(x)) return this.b.string(String(Math.round(x.v * 100) / 100));
    const out = this.b.bytes();
    if (x.scale === 1) {
      this.w.op(OP.NUMTOSTRING, [out, x.id]);
      return out;
    }
    const whole = this.temp();
    const frac = this.temp();
    const ws = this.b.bytes();
    const fs = this.b.bytes();
    const done = this.w.label();
    const one = this.w.label();
    const pos = this.w.label();
    this.w.op(OP.DIV, [whole, x.id, this.k(1000)]);
    this.w.op(OP.MOD, [frac, x.id, this.k(1000)]);
    const af = this.abs(frac);
    this.w.op(OP.DIV, [af, af, this.k(10)]); // hundredths
    this.w.op(OP.NUMTOSTRING, [ws, whole]);
    // −0.5: the whole part is 0 and has no sign
    this.w.brtst(CC.NE, pos, whole);
    this.w.brtst(CC.GE, pos, x.id);
    // STRCAT into a fresh string: the firmware resizes the destination before copying the sources
    this.w.op(OP.STRCAT, [out, this.b.string('-'), ws]);
    this.w.op(OP.MOV, [ws, out]);
    this.w.place(pos);
    this.w.op(OP.MOV, [out, ws]);
    this.w.brtst(CC.EQ, done, af);
    const tens = this.temp();
    this.w.op(OP.MOD, [tens, af, this.k(10)]);
    this.w.brtst(CC.EQ, one, tens);
    // two digits: pad 5 → "05"
    const pad = this.w.label();
    this.w.op(OP.NUMTOSTRING, [fs, af]);
    this.w.brcmp(CC.GE, pad, af, this.k(10));
    const padded = this.b.bytes();
    this.w.op(OP.STRCAT, [padded, this.b.string('0'), fs]);
    this.w.op(OP.MOV, [fs, padded]);
    this.w.place(pad);
    this.w.op(OP.STRCAT, [out, ws, this.b.string('.'), fs]);
    this.w.jmp(done);
    this.w.place(one);
    this.w.op(OP.DIV, [tens, af, this.k(10)]);
    this.w.op(OP.NUMTOSTRING, [fs, tens]);
    this.w.op(OP.STRCAT, [out, ws, this.b.string('.'), fs]);
    this.w.place(done);
    return out;
  }
  draw(textId, yId, clearId) {
    const p = this.per('draw', () => this.b.cluster([TC.SBYTE, [TC.SWORD, TC.SWORD], 'bytes', TC.ULONG]));
    const loc = p.f[1]; // the location cluster; its x and y follow it in the table
    this.w.op(OP.MOV, [loc + 1, this.k(0)]);
    this.w.op(OP.MOV, [loc + 2, yId]);
    this.w.op(OP.MOV, [p.f[2], textId]);
    this.w.op(OP.MOV, [p.f[3], clearId]);
    this.w.op(OP.SYSCALL, [SYS.DRAW_TEXT, p.id]);
  }
  /**
   * A dot, line or circle (DrawPoint / DrawLine / DrawCircle). xs: integer items in the blocks'
   * dots (y down); the NXT counts y from the bottom.
   */
  shape(kind, xs, clearId) {
    const flip = (y) => {
      const t = this.temp();
      this.w.op(OP.SUB, [t, this.k(SCREEN.h - 1), y]);
      return t;
    };
    const sys = { dot: SYS.DRAW_POINT, line: SYS.DRAW_LINE, circle: SYS.DRAW_CIRCLE }[kind];
    const p = this.per(kind, () => this.b.cluster(
      kind === 'dot' ? [TC.SBYTE, [TC.SWORD, TC.SWORD], TC.ULONG]
        : kind === 'line' ? [TC.SBYTE, [TC.SWORD, TC.SWORD], [TC.SWORD, TC.SWORD], TC.ULONG]
          : [TC.SBYTE, [TC.SWORD, TC.SWORD], TC.UBYTE, TC.ULONG]));
    this.w.op(OP.MOV, [p.f[1] + 1, xs[0]]);
    this.w.op(OP.MOV, [p.f[1] + 2, flip(xs[1])]);
    if (kind === 'line') {
      this.w.op(OP.MOV, [p.f[2] + 1, xs[2]]);
      this.w.op(OP.MOV, [p.f[2] + 2, flip(xs[3])]);
    } else if (kind === 'circle') this.w.op(OP.MOV, [p.f[2], xs[2]]);
    this.w.op(OP.MOV, [p.f[kind === 'dot' ? 2 : 3], clearId]);
    this.w.op(OP.SYSCALL, [sys, p.id]);
    this.screenTouched();
  }
  screenTouched() {
    this.line ??= this.b.scalar(TC.SLONG);
    this.w.op(OP.MOV, [this.line, this.k(0)]);
  }
  picture(id) {
    pictureShapes(id, SCREEN.w, SCREEN.h).forEach((s, i) =>
      this.shape(s.kind, s.kind === 'circle' ? [s.x, s.y, s.r].map((v) => this.k(v)) : [s.x1, s.y1, s.x2, s.y2].map((v) => this.k(v)), this.k(i === 0 ? 1 : 0)));
  }

  /** print: the next of the screen's 8 lines, clearing the screen when it starts again at the top. */
  print(textId) {
    this.line ??= this.b.scalar(TC.SLONG);
    const y = this.temp();
    const clear = this.temp();
    this.w.op(OP.MUL, [y, this.line, this.k(8)]);
    this.w.op(OP.SUB, [y, this.k(56), y]);
    this.w.op(OP.CMP, [clear, this.line, this.k(0)], CC.EQ);
    this.draw(textId, y, clear);
    this.w.op(OP.ADD, [this.line, this.line, this.k(1)]);
    this.w.op(OP.MOD, [this.line, this.line, this.k(8)]);
  }

  // ---- statements
  stack(b) {
    for (; b; b = b.getNextBlock()) if (b.isEnabled()) this.statement(b);
  }

  statement(b) {
    const f = (n) => b.getFieldValue(n);
    const dir = () => Number(f('DIR')) || 1;
    const speed = () => this.arith('MULTIPLY', this.input(b, 'SPEED', 50), K(dir()));
    const neg = (x) => this.arith('MULTIPLY', x, K(-1));
    const tank = () => !this.ctx.car || (this.unsupported.add('car'), false);
    switch (b.type) {
      case 'nxt_drive': if (tank()) this.tracks(speed(), speed()); return;
      case 'nxt_tracks': if (tank()) this.tracks(this.input(b, 'LEFT'), this.input(b, 'RIGHT')); return;
      case 'nxt_stop': this.stopWheels(); return;
      case 'nxt_drive_for':
      case 'nxt_turn_for': {
        if (!tank()) return;
        const s = speed();
        this.tracks(s, b.type === 'nxt_turn_for' ? neg(s) : s);
        this.sleepMs(this.at(this.input(b, 'SECS', 1), 1000));
        this.stopWheels();
        return;
      }
      case 'nxt_drive_rot': {
        if (!tank()) return;
        const s = speed();
        this.wheelDegrees(s, s, this.arith('MULTIPLY', this.input(b, 'ROT', 1), K(360)));
        return;
      }
      case 'nxt_turn_deg': {
        if (!tank()) return;
        const s = speed();
        const ratio = (Number(this.ctx.axle) || 11.5) / (Number(this.ctx.wheel) || 5.6);
        this.wheelDegrees(s, neg(s), this.arith('MULTIPLY', this.input(b, 'ANGLE', 90), K(ratio)));
        return;
      }
      case 'nxt_steer': {
        if (!tank()) return;
        const st = this.input(b, 'STEERING');
        const sp = this.input(b, 'SPEED', 50);
        if (isConst(st)) {
          const s = Math.max(-100, Math.min(100, st.v));
          const inner = this.arith('MULTIPLY', sp, K(1 - Math.abs(s) / 50));
          this.tracks(s >= 0 ? sp : inner, s <= 0 ? sp : inner);
          return;
        }
        const s = this.clamp(this.at(st, 1), -100, 100);
        const spd = this.at(sp, 1);
        const inner = this.temp();
        const L = this.temp();
        const R = this.temp();
        this.w.op(OP.SUB, [inner, this.k(50), this.abs(s)]);
        this.w.op(OP.MUL, [inner, inner, spd]);
        this.w.op(OP.DIV, [inner, inner, this.k(50)]);
        const right = this.w.label();
        const go = this.w.label();
        this.w.op(OP.MOV, [L, spd]);
        this.w.op(OP.MOV, [R, spd]);
        this.w.brtst(CC.LT, right, s);
        this.w.op(OP.MOV, [R, inner]);
        this.w.jmp(go);
        this.w.place(right);
        this.w.op(OP.MOV, [L, inner]);
        this.w.place(go);
        this.tracks(this.item(L), this.item(R));
        return;
      }
      case 'nxt_action': {
        const n = f('LONG') === 'true' ? 4 : 2;
        const m = this.ctx.actionMotor;
        if (m == null) return this.tone(K(n === 4 ? 440 : 880), K(200));
        for (let i = 0; i < n; i++) {
          this.rotate(m, K(90), K(75));
          this.rotate(m, K(-90), K(75));
        }
        return;
      }

      case 'nxt_motor_on': this.motor(Number(f('PORT')), this.side(this.input(b, 'POWER', 75), 1)); return;
      case 'nxt_motor_stop': this.coast(Number(f('PORT'))); return;
      case 'nxt_motor_rotate': this.rotate(Number(f('PORT')), this.input(b, 'DEG', 360), this.input(b, 'POWER', 75)); return;
      case 'nxt_motor_reset': this.w.op(OP.SETOUT, [this.k(Number(f('PORT'))), OUT.FLAGS, this.k(RESET_ROTATION)]); return;

      case 'nxt_wait': this.sleepMs(this.at(this.input(b, 'SECS', 1), 1000)); return;
      case 'nxt_wait_until': {
        const loop = this.w.label();
        this.w.place(loop);
        this.cond(b.getInputTargetBlock('COND'), loop, false);
        return;
      }
      case 'nxt_forever': return this.loop(b, null);
      case 'controls_repeat_ext': {
        const n = this.temp();
        this.w.op(OP.MOV, [n, this.at(this.input(b, 'TIMES', 10), 1)]);
        return this.loop(b, (end) => {
          this.w.brtst(CC.LE, end, n);
          this.w.op(OP.SUB, [n, n, this.k(1)]);
        });
      }
      case 'controls_whileUntil':
        return this.loop(b, (end) => this.cond(b.getInputTargetBlock('BOOL'), end, f('MODE') === 'UNTIL'));
      case 'controls_for': {
        const v = this.variable(f('VAR'));
        const to = this.temp();
        const step = this.temp();
        this.w.op(OP.MOV, [v, this.at(this.input(b, 'FROM', 1), 1000)]);
        this.w.op(OP.MOV, [to, this.at(this.input(b, 'TO', 10), 1000)]);
        this.w.op(OP.MOV, [step, this.abs(this.at(this.input(b, 'BY', 1), 1000))]);
        const up = this.w.label();
        this.w.brcmp(CC.LE, up, v, to);
        this.w.op(OP.NEG, [step, step]);
        this.w.place(up);
        return this.loop(b, (end) => {
          const down = this.w.label();
          const ok = this.w.label();
          this.w.brtst(CC.LT, down, step);
          this.w.brcmp(CC.GT, end, v, to);
          this.w.jmp(ok);
          this.w.place(down);
          this.w.brcmp(CC.LT, end, v, to);
          this.w.place(ok);
        }, () => this.w.op(OP.ADD, [v, v, step]));
      }
      case 'controls_flow_statements': {
        const l = this.loops[this.loops.length - 1];
        if (!l) return;
        this.w.jmp(f('FLOW') === 'BREAK' ? l.end : l.next);
        return;
      }
      case 'controls_if': {
        const end = this.w.label();
        for (let i = 0; b.getInput(`IF${i}`); i++) {
          const next = this.w.label();
          this.cond(b.getInputTargetBlock(`IF${i}`), next, false);
          this.stack(b.getInputTargetBlock(`DO${i}`));
          this.w.jmp(end);
          this.w.place(next);
        }
        if (b.getInput('ELSE')) this.stack(b.getInputTargetBlock('ELSE'));
        this.w.place(end);
        return;
      }
      case 'variables_set': {
        const val = b.getInputTargetBlock('VALUE');
        if (val && (val.type === 'text' || val.type === 'text_join')) {
          this.unsupported.add('textVariable');
          return;
        }
        this.w.op(OP.MOV, [this.variable(f('VAR')), this.at(this.input(b, 'VALUE'), 1000)]);
        return;
      }
      case 'math_change': {
        const v = this.variable(f('VAR'));
        this.w.op(OP.ADD, [v, v, this.at(this.input(b, 'DELTA', 1), 1000)]);
        return;
      }

      case 'nxt_tone': this.tone(this.input(b, 'HZ', 440), this.input(b, 'MS', 300)); return;
      case 'nxt_note': {
        let hz = 0;
        try {
          hz = noteToHz(String(f('NOTE')));
        } catch {}
        if (hz) this.tone(K(hz), this.input(b, 'MS', 300));
        else this.sleepMs(this.at(this.input(b, 'MS', 300), 1));
        return;
      }
      case 'nxt_sound_file': {
        const fileP = this.per('file', () => this.b.cluster([TC.SBYTE, 'bytes', TC.UBYTE, TC.UBYTE]));
        const stateP = this.per('state', () => this.b.cluster([TC.UBYTE, TC.UBYTE]));
        const p = fileP;
        this.w.op(OP.MOV, [p.f[1], this.b.string(String(f('FILE')).slice(0, 19))]);
        this.w.op(OP.MOV, [p.f[3], this.k(3)]);
        this.w.op(OP.SYSCALL, [SYS.SOUND_PLAY_FILE, p.id]);
        const loop = this.w.label();
        this.w.place(loop);
        this.w.op(OP.SYSCALL, [SYS.SOUND_GET_STATE, stateP.id]);
        this.w.brtst(CC.NE, loop, stateP.f[1]);
        return;
      }
      case 'nxt_say': {
        // the brick has no voice: the text stays in the middle of a clear screen
        const t = this.text(b.getInputTargetBlock('TEXT'));
        this.draw(t, this.k(32), this.k(1));
        this.line ??= this.b.scalar(TC.SLONG);
        this.w.op(OP.MOV, [this.line, this.k(0)]);
        return;
      }
      case 'nxt_print': this.print(this.text(b.getInputTargetBlock('TEXT'))); return;
      case 'nxt_screen_picture': this.picture(f('PIC')); return;
      case 'nxt_screen_line': this.shape('line', ['X1', 'Y1', 'X2', 'Y2'].map((n) => this.at(this.input(b, n, 0), 1)), this.k(0)); return;
      case 'nxt_screen_circle': this.shape('circle', [['X', 50], ['Y', 32], ['R', 20]].map(([n, d]) => this.at(this.input(b, n, d), 1)), this.k(0)); return;
      case 'nxt_screen_dot': this.shape('dot', [['X', 50], ['Y', 32]].map(([n, d]) => this.at(this.input(b, n, d), 1)), this.k(0)); return;
      case 'nxt_screen_clear':
        this.draw(this.b.string(''), this.k(0), this.k(1));
        this.screenTouched();
        return;
      case 'nxt_timer_reset': this.w.op(OP.GETTICK, [this.timerStart]); return;

      case 'procedures_callnoreturn': this.call(b, false); return;
      case 'procedures_ifreturn': {
        const fn = this.inlining[this.inlining.length - 1];
        if (!fn) return;
        const skip = this.w.label();
        this.cond(b.getInputTargetBlock('CONDITION'), skip, false);
        if (fn.result != null && b.getInput('VALUE')) this.w.op(OP.MOV, [fn.result, this.at(this.input(b, 'VALUE'), 1000)]);
        this.w.jmp(fn.end);
        this.w.place(skip);
        return;
      }
      default:
        this.unsupported.add(b.type);
    }
  }

  /** A loop; `test(end)` jumps to `end` to leave, `after()` runs before the next round. */
  loop(b, test, after) {
    const top = this.w.label();
    const next = this.w.label();
    const end = this.w.label();
    this.w.place(top);
    test?.(end);
    this.loops.push({ end, next });
    this.stack(b.getInputTargetBlock('DO'));
    this.loops.pop();
    this.w.place(next);
    after?.();
    this.w.jmp(top);
    this.w.place(end);
  }

  /** User functions are written out where they are called (the brick can't call itself). */
  call(b, wantResult) {
    const name = b.getFieldValue('NAME');
    const def = Blockly.Procedures.getDefinition(name, b.workspace);
    if (!def || !def.isEnabled()) return K(0);
    if (this.inlining.length > 8 || this.inlining.some((x) => x.def === def)) {
      this.unsupported.add('recursion');
      return K(0);
    }
    // arguments first (they may read the parameters of an outer call)
    const params = def.getVarModels?.() ?? [];
    const args = params.map((_, i) => this.at(this.input(b, `ARG${i}`), 1000));
    params.forEach((m, i) => this.w.op(OP.MOV, [this.variable(m.getId()), args[i]]));
    const fn = { def, end: this.w.label(), result: wantResult ? this.temp() : null };
    this.inlining.push(fn);
    this.stack(def.getInputTargetBlock('STACK'));
    if (fn.result != null && def.getInput('RETURN')) this.w.op(OP.MOV, [fn.result, this.at(this.input(def, 'RETURN'), 1000)]);
    this.inlining.pop();
    this.w.place(fn.end);
    return fn.result != null ? this.item(fn.result, 1000) : K(0);
  }

  // ---- the program
  compile(workspace) {
    const hats = workspace.getTopBlocks(true).filter((b) => b.type === 'nxt_start' && b.isEnabled());
    // one sensor kind per port, the first one used decides
    for (const b of workspace.getAllBlocks(false)) {
      const kind = sensorOf(b);
      if (!kind || !b.isEnabled()) continue;
      const port = Number(b.getFieldValue('PORT'));
      if (!this.sensors.has(port)) this.sensors.set(port, kind);
    }
    const entry = this.b.clump();
    this.w = entry;
    this.timerStart = this.b.scalar(TC.SLONG);
    this.w.op(OP.GETTICK, [this.timerStart]);
    for (const [port, kind] of this.sensors) {
      const s = SENSOR[kind];
      const p = this.k(port);
      this.w.op(OP.SETIN, [this.k(s.type), p, IN.TYPE]);
      this.w.op(OP.SETIN, [this.k(s.mode), p, IN.MODE]);
      this.w.op(OP.SETIN, [this.k(1), p, IN.INVALID]);
      const wait = this.w.label();
      const flag = this.temp();
      this.w.place(wait);
      this.w.op(OP.GETIN, [flag, p, IN.INVALID]);
      this.w.brtst(CC.NE, wait, flag);
    }
    if ([...this.sensors.values()].includes('ultrasonic')) this.sleepMs(this.k(100)); // the sensor wakes up
    const clumps = hats.map((hat) => {
      const w = this.b.clump({ fireCount: 1 });
      this.w = w;
      this.stack(hat.getInputTargetBlock('DO'));
      w.finish();
      return w;
    });
    this.w = entry;
    entry.finish(clumps);
    return { bytes: this.b.build(), starts: hats.length, unsupported: [...this.unsupported] };
  }
}

/**
 * Compile the workspace to an NXT program. context: robot wheels (left, right, dirLeft, dirRight,
 * wheel, axle, actionMotor, car) and the kit's light threshold.
 * Returns { bytes: Uint8Array, starts, unsupported: [block types or reasons] }.
 */
export function compileRxe(workspace, context = {}) {
  return new Compiler({ ...DEFAULTS, ...context }).compile(workspace);
}

/** A file name the NXT accepts (15.3, printable ASCII). */
export function rxeName(project) {
  const base = brickName(project, 15).replace(/[^\w\- ]/g, '').trim();
  return `${base || 'ZiBrick'}.rxe`;
}
