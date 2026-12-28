// Blocks → an EV3 program file (.rbf) that runs on the brick by itself: the child uploads it,
// unplugs the phone and starts it from the EV3 menu (File Navigation → Zibrick → the program).
//
// The EV3 has floats, so every number is a float (DATAF) here: no scales like on the NXT.
// Units follow the JavaScript runtime (stores/program.js), so a program means the same:
// power −100..100, seconds, wheel turns, degrees, distance in cm, LEGO color numbers 1–7.
// Every start block is a BLOCK object of the main thread: all start together, the program ends
// when all of them are done. Blocks the brick can't run are listed in `unsupported`.
import * as Blockly from 'blockly/core';
import { noteToHz } from '@/lib/music.js';
import { brickName } from '@/lib/names.js'; // also makes screen text ASCII: the EV3 font has no other letters
import { PROJECTS } from '@/lib/ev3.js';
import { RbfBuilder, OP, MATH, STRINGS, SOUND, DRAW, UI_READ, INPUT_DEVICE, lc, lcf, lcs, gv } from '@/lib/rbf.js';
import { IR_SEEK, IR_REMOTE, IR_CHANNELS, irCodesWith } from '@/lib/irbeacon.js';
import './blocks.js'; // block definitions
import { pictureShapes, fitShapes, screenScale, SCREEN } from '@/lib/lcd.js';
import { EV3_SCREEN } from '@/lib/ev3.js';

const DEFAULTS = { left: 1, right: 2, dirLeft: 1, dirRight: 1, wheel: 5.6, axle: 11.5, actionMotor: null, lightThreshold: 50, car: false };

// sensor mode per kind (the sensor type is the one the EV3 detected)
const MODE = { touch: 0, lightActive: 0, lightAmbient: 1, colorFull: 2, ultrasonic: 0, soundDb: 0, gyro: 0, infrared: 0, irBeacon: IR_SEEK, irRemote: IR_REMOTE };
const SENSOR_OF = { nxt_touch: 'touch', nxt_distance: 'ultrasonic', nxt_on_line: 'lightActive', nxt_sound_level: 'soundDb', nxt_color_is: 'colorFull', nxt_gyro: 'gyro', nxt_infrared: 'infrared', nxt_beacon: 'irBeacon', nxt_beacon_seen: 'irBeacon', nxt_ir_button: 'irRemote' };
// one physical sensor per port; its modes may mix in one program (each read names its mode)
const DEVICE_OF = { touch: 'touch', lightActive: 'color', lightAmbient: 'color', colorFull: 'color', ultrasonic: 'ultrasonic', soundDb: 'sound', gyro: 'gyro', infrared: 'ir', irBeacon: 'ir', irRemote: 'ir' };
const sensorOf = (b) => (b.type === 'nxt_light' ? (b.getFieldValue('LED') === 'lightAmbient' ? 'lightAmbient' : 'lightActive') : SENSOR_OF[b.type]);

// jump when (a OP b) / its opposite
const JR = { LT: OP.JR_LTF, GT: OP.JR_GTF, LTE: OP.JR_LTEQF, GTE: OP.JR_GTEQF, EQ: OP.JR_EQF, NEQ: OP.JR_NEQF };
const NOT = { LT: 'GTE', GTE: 'LT', GT: 'LTE', LTE: 'GT', EQ: 'NEQ', NEQ: 'EQ' };
const CP = { LT: OP.CP_LTF, GT: OP.CP_GTF, LTE: OP.CP_LTEQF, GTE: OP.CP_GTEQF, EQ: OP.CP_EQF, NEQ: OP.CP_NEQF };
const CMP_FN = { LT: (a, b) => a < b, GT: (a, b) => a > b, LTE: (a, b) => a <= b, GTE: (a, b) => a >= b, EQ: (a, b) => a === b, NEQ: (a, b) => a !== b };

const SCREEN_LINES = 10; // 128 px high, a line every 12 px
const LINE_PX = 12;
const NUM_TEXT = 16; // room for a number as text
const VOLUME = 50;
const LINE_CHARS = 21; // 178 px / 8 px
const SHOW_END_MS = 10000; // the brick goes back to its menu when a program ends: leave the screen readable

const K = (v) => ({ k: 'const', v });
const isConst = (x) => x.k === 'const';

class Compiler {
  constructor(ctx) {
    this.ctx = ctx;
    this.b = new RbfBuilder();
    this.vars = new Map();
    this.sensors = new Map(); // port → kind
    this.unsupported = new Set();
    this.loops = [];
    this.inlining = [];
  }

  // ---- values
  tempF() {
    return this.b.float();
  }
  /** A float parameter. */
  f(x) {
    return isConst(x) ? lcf(x.v) : gv(x.g);
  }
  /** The value in a float variable (a constant gets one). */
  var(x) {
    if (!isConst(x)) return x;
    const t = this.tempF();
    this.w.op(OP.MOVEF_F, lcf(x.v), gv(t));
    return { g: t };
  }
  op2(opcode, a, c) {
    const t = this.tempF();
    this.w.op(opcode, this.f(a), this.f(c), gv(t));
    return { g: t };
  }
  math(cmd, ...xs) {
    const t = this.tempF();
    this.w.op(OP.MATH, lc(cmd), ...xs.map((x) => this.f(x)), gv(t));
    return { g: t };
  }
  /** An integer parameter of `bytes` (1, 2, 4) from a value, rounded like the JS runtime. */
  int(x, bytes, lo, hi) {
    if (isConst(x)) return lc(Math.max(lo, Math.min(hi, Math.floor(x.v + 0.5))));
    const r = this.clampF(this.math(MATH.FLOOR, this.op2(OP.ADDF, x, K(0.5))), lo, hi);
    const t = bytes === 1 ? this.b.int8() : bytes === 2 ? this.b.int16() : this.b.int32();
    this.w.op(bytes === 1 ? OP.MOVEF_8 : bytes === 2 ? OP.MOVEF_16 : OP.MOVEF_32, gv(r.g), gv(t));
    return gv(t);
  }
  i8(x, lo = -127, hi = 127) {
    return this.int(x, 1, lo, hi);
  }
  i16(x, lo = -32767, hi = 32767) { // −32768 is the firmware's NaN
    return this.int(x, 2, lo, hi);
  }
  i32(x, lo = -2147483648, hi = 2147483647) {
    return this.int(x, 4, lo, hi);
  }
  /** x limited to lo..hi (numbers or values), in a new variable. */
  clampF(x, lo, hi) {
    const t = this.tempF();
    const L = typeof lo === 'number' ? K(lo) : lo;
    const H = typeof hi === 'number' ? K(hi) : hi;
    const a = this.w.label();
    const c = this.w.label();
    this.w.op(OP.MOVEF_F, this.f(x), gv(t));
    this.w.op(OP.JR_LTEQF, gv(t), this.f(H), a);
    this.w.op(OP.MOVEF_F, this.f(H), gv(t));
    this.w.place(a);
    this.w.op(OP.JR_GTEQF, gv(t), this.f(L), c);
    this.w.op(OP.MOVEF_F, this.f(L), gv(t));
    this.w.place(c);
    return { g: t };
  }
  flag(cpOp, a, c) {
    const fl = this.b.int8();
    const t = this.tempF();
    this.w.op(cpOp, this.f(a), this.f(c), gv(fl));
    this.w.op(OP.MOVE8_F, gv(fl), gv(t));
    return { g: t };
  }
  per(name, make) {
    const cache = (this.w._vars ??= {});
    return (cache[name] ??= make());
  }

  // ---- time
  /** Wait ms milliseconds (a value). */
  sleepMs(ms) {
    const timer = this.per('timer', () => this.b.int32());
    this.w.op(OP.TIMER_WAIT, this.i32(ms, 0, 86400000), gv(timer));
    this.w.op(OP.TIMER_READY, gv(timer));
  }
  /** ms since the program started (or the timer was reset), as an int32 variable. */
  now() {
    const t = this.b.int32();
    this.w.op(OP.TIMER_READ, gv(t));
    return t;
  }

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
      case 'variables_get': return { g: this.variable(f('VAR')) };
      case 'math_arithmetic': return this.arith(f('OP'), this.input(b, 'A'), this.input(b, 'B'));
      case 'math_modulo': {
        const a = this.input(b, 'DIVIDEND');
        const c = this.input(b, 'DIVISOR');
        if (isConst(a) && isConst(c)) return K(a.v % c.v);
        return this.math(MATH.MOD, a, c);
      }
      case 'math_single': return this.single(b, f('OP'), this.input(b, 'NUM'));
      case 'math_round': {
        const x = this.input(b, 'NUM');
        const op = f('OP');
        if (isConst(x)) return K({ ROUND: Math.round, ROUNDUP: Math.ceil, ROUNDDOWN: Math.floor }[op](x.v));
        if (op === 'ROUNDUP') return this.math(MATH.CEIL, x);
        if (op === 'ROUNDDOWN') return this.math(MATH.FLOOR, x);
        return this.math(MATH.FLOOR, this.op2(OP.ADDF, x, K(0.5))); // like Math.round: halves up
      }
      case 'math_constrain': {
        const x = this.input(b, 'VALUE', 0);
        const lo = this.input(b, 'LOW', 0);
        const hi = this.input(b, 'HIGH', 100);
        if (isConst(x) && isConst(lo) && isConst(hi)) return K(Math.min(hi.v, Math.max(lo.v, x.v)));
        return this.clampF(x, lo, hi);
      }
      case 'math_random_int': {
        const r = this.b.int16();
        const t = this.tempF();
        // like Blockly: from > to is swapped
        const lo = this.var(this.input(b, 'FROM', 1));
        const hi = this.var(this.input(b, 'TO', 100));
        const a = this.tempF();
        const c = this.tempF();
        const ok = this.w.label();
        this.w.op(OP.MOVEF_F, gv(lo.g), gv(a));
        this.w.op(OP.MOVEF_F, gv(hi.g), gv(c));
        this.w.op(OP.JR_LTEQF, gv(a), gv(c), ok);
        this.w.op(OP.MOVEF_F, gv(hi.g), gv(a));
        this.w.op(OP.MOVEF_F, gv(lo.g), gv(c));
        this.w.place(ok);
        this.w.op(OP.RANDOM, this.i16({ g: a }), this.i16({ g: c }), gv(r));
        this.w.op(OP.MOVE16_F, gv(r), gv(t));
        return { g: t };
      }
      case 'math_number_property': {
        const x = this.input(b, 'NUMBER_TO_CHECK');
        const prop = f('PROPERTY');
        if (prop === 'POSITIVE') return this.flag(OP.CP_GTF, x, K(0));
        if (prop === 'NEGATIVE') return this.flag(OP.CP_LTF, x, K(0));
        if (prop === 'WHOLE') return this.flag(OP.CP_EQF, x, this.math(MATH.FLOOR, x));
        if (prop === 'EVEN' || prop === 'ODD' || prop === 'DIVISIBLE_BY') {
          const d = prop === 'DIVISIBLE_BY' ? this.input(b, 'DIVISOR', 1) : K(2);
          const m = this.math(MATH.MOD, this.math(MATH.ABS, x), d);
          return this.flag(prop === 'ODD' ? OP.CP_EQF : OP.CP_EQF, m, K(prop === 'ODD' ? 1 : 0));
        }
        this.unsupported.add(`${b.type}:${prop}`);
        return K(0);
      }
      case 'logic_compare': {
        const a = this.input(b, 'A');
        const c = this.input(b, 'B');
        const op = f('OP');
        if (isConst(a) && isConst(c)) return K(CMP_FN[op](a.v, c.v) ? 1 : 0);
        return this.flag(CP[op], a, c);
      }
      case 'logic_operation':
      case 'logic_negate': {
        // through branches, so "and"/"or" stop early like everywhere else
        const t = this.tempF();
        const no = this.w.label();
        this.w.op(OP.MOVEF_F, lcf(0), gv(t));
        this.cond(b, no, false);
        this.w.op(OP.MOVEF_F, lcf(1), gv(t));
        this.w.place(no);
        return { g: t };
      }
      case 'nxt_touch': case 'nxt_light': case 'nxt_sound_level': case 'nxt_distance': case 'nxt_gyro': case 'nxt_infrared':
        return this.readSensor(b);
      case 'nxt_on_line': return this.flag(OP.CP_LTF, this.readSensor(b), K(this.ctx.lightThreshold));
      case 'nxt_beacon':
      case 'nxt_beacon_seen': {
        const ch = Number(f('CH')) - 1;
        const v = this.irValues(b, IR_CHANNELS * 2);
        const heading = { g: v[ch * 2] };
        const dist = { g: v[ch * 2 + 1] };
        // −128: this channel's beacon isn't seen
        if (b.type === 'nxt_beacon_seen') return this.flag(OP.CP_GTEQF, dist, K(0));
        const t = this.tempF();
        const unseen = this.w.label();
        const done = this.w.label();
        this.w.op(OP.JR_LTF, gv(dist.g), lcf(0), unseen);
        this.w.op(OP.MOVEF_F, gv((f('WHAT') === 'heading' ? heading : dist).g), gv(t));
        this.w.op(OP.JR, done);
        this.w.place(unseen);
        this.w.op(OP.MOVEF_F, lcf(f('WHAT') === 'heading' ? 0 : 100), gv(t));
        this.w.place(done);
        return { g: t };
      }
      case 'nxt_ir_button': {
        const code = this.irValues(b, IR_CHANNELS)[Number(f('CH')) - 1];
        const t = this.tempF();
        const yes = this.w.label();
        const done = this.w.label();
        for (const c of irCodesWith(f('BUTTON'))) this.w.op(OP.JR_EQF, gv(code), lcf(c), yes);
        this.w.op(OP.MOVEF_F, lcf(0), gv(t));
        this.w.op(OP.JR, done);
        this.w.place(yes);
        this.w.op(OP.MOVEF_F, lcf(1), gv(t));
        this.w.place(done);
        return { g: t };
      }
      case 'nxt_color_is': return this.flag(OP.CP_EQF, this.readSensor(b), K(Number(f('COLOR')) || 0));
      case 'nxt_motor_degrees': {
        const c = this.b.int32();
        const t = this.tempF();
        this.w.op(OP.OUTPUT_GET_COUNT, lc(0), lc(Number(f('PORT'))), gv(c));
        this.w.op(OP.MOVE32_F, gv(c), gv(t));
        return { g: t };
      }
      case 'nxt_timer': {
        const t = this.now();
        const s = this.tempF();
        this.w.op(OP.SUB32, gv(t), gv(this.timerStart), gv(t));
        this.w.op(OP.MOVE32_F, gv(t), gv(s));
        this.w.op(OP.DIVF, gv(s), lcf(1000), gv(s));
        return { g: s };
      }
      case 'nxt_battery': {
        const t = this.tempF();
        this.w.op(OP.UI_READ, lc(UI_READ.GET_VBATT), gv(t));
        return { g: t };
      }
      case 'procedures_callreturn': return this.call(b, true);
      default:
        this.unsupported.add(b.type);
        return K(0);
    }
  }

  arith(op, a, c) {
    if (isConst(a) && isConst(c)) {
      const v = { ADD: a.v + c.v, MINUS: a.v - c.v, MULTIPLY: a.v * c.v, DIVIDE: a.v / c.v, POWER: a.v ** c.v }[op];
      return K(v);
    }
    const code = { ADD: OP.ADDF, MINUS: OP.SUBF, MULTIPLY: OP.MULF, DIVIDE: OP.DIVF }[op];
    if (code) return this.op2(code, a, c);
    if (op === 'POWER') return this.math(MATH.POW, a, c);
    this.unsupported.add(`math_arithmetic:${op}`);
    return K(0);
  }

  single(b, op, x) {
    const fns = { ROOT: Math.sqrt, ABS: Math.abs, NEG: (v) => -v, LN: Math.log, LOG10: Math.log10, EXP: Math.exp, POW10: (v) => 10 ** v };
    if (isConst(x) && fns[op]) return K(fns[op](x.v));
    const cmd = { ROOT: MATH.SQRT, ABS: MATH.ABS, NEG: MATH.NEGATE, LN: MATH.LN, LOG10: MATH.LOG, EXP: MATH.EXP }[op];
    if (cmd) return this.math(cmd, x);
    if (op === 'POW10') return this.math(MATH.POW, K(10), x);
    this.unsupported.add(`${b.type}:${op}`);
    return K(0);
  }

  /** Jump to `label` when the condition block is `jumpIf` (true/false). */
  cond(b, label, jumpIf) {
    if (!b) {
      if (!jumpIf) this.w.op(OP.JR, label);
      return;
    }
    if (b.type === 'logic_negate') return this.cond(b.getInputTargetBlock('BOOL'), label, !jumpIf);
    if (b.type === 'logic_operation') {
      const and = b.getFieldValue('OP') === 'AND';
      const A = b.getInputTargetBlock('A');
      const B = b.getInputTargetBlock('B');
      if (and !== jumpIf) {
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
      const op = b.getFieldValue('OP');
      if (!(isConst(a) && isConst(c))) {
        this.w.op(JR[jumpIf ? op : NOT[op]], this.f(a), this.f(c), label);
        return;
      }
    }
    const v = this.expr(b);
    if (isConst(v)) {
      if (!!v.v === jumpIf) this.w.op(OP.JR, label);
      return;
    }
    this.w.op(jumpIf ? OP.JR_NEQF : OP.JR_EQF, gv(v.g), lcf(0), label);
  }

  variable(varId) {
    if (!this.vars.has(varId)) this.vars.set(varId, this.b.float());
    return this.vars.get(varId);
  }

  // ---- sensors
  readSensor(b) {
    const port = Number(b.getFieldValue('PORT'));
    const kind = sensorOf(b);
    this.checkPort(port, kind);
    const t = this.tempF();
    this.w.op(OP.INPUT_READSI, lc(0), lc(port), lc(0), lc(MODE[kind]), gv(t));
    return { g: t };
  }

  /** Two different sensors wanted on one port: the program can't be right. */
  checkPort(port, kind) {
    if (DEVICE_OF[this.sensors.get(port)] !== DEVICE_OF[kind]) this.unsupported.add('sensorConflict');
  }

  /** All values of the IR sensor's mode for this block (seek: 8, remote: 4), as float variables. */
  irValues(b, n) {
    const port = Number(b.getFieldValue('PORT'));
    const kind = sensorOf(b);
    this.checkPort(port, kind);
    const out = Array.from({ length: n }, () => this.tempF());
    this.w.op(OP.INPUT_DEVICE, lc(INPUT_DEVICE.READY_SI), lc(0), lc(port), lc(0), lc(MODE[kind]), lc(n), ...out.map((g) => gv(g)));
    return out;
  }

  // ---- motors (ports A–D = 0–3; speed-regulated, like the NXT programs)
  motor(port, speed) {
    if (isConst(speed) && !speed.v) return this.coast(port);
    this.w.op(OP.OUTPUT_SPEED, lc(0), lc(1 << port), this.i8(speed, -100, 100));
    this.w.op(OP.OUTPUT_START, lc(0), lc(1 << port));
  }
  coast(port) {
    this.w.op(OP.OUTPUT_STOP, lc(0), lc(1 << port), lc(0));
  }
  side(x, dir) {
    if (isConst(x)) return K(Math.max(-100, Math.min(100, x.v)) * dir);
    const c = this.clampF(x, -100, 100);
    return dir < 0 ? this.math(MATH.NEGATE, c) : c;
  }
  // mecanum wheels: the rear motors (leftRear, rightRear) turn with the front one of their side
  get mecanum() {
    return this.ctx.leftRear != null && this.ctx.rightRear != null && !this.ctx.car;
  }
  tracks(l, r) {
    const c = this.ctx;
    const ls = this.side(l, c.dirLeft);
    const rs = this.side(r, c.dirRight);
    this.motor(c.left, ls);
    if (c.right !== c.left) this.motor(c.right, rs);
    if (this.mecanum) {
      this.motor(c.leftRear, ls);
      this.motor(c.rightRear, rs);
    }
  }
  stopWheels() {
    const c = this.ctx;
    for (const p of new Set([c.left, c.right, ...(this.mecanum ? [c.leftRear, c.rightRear] : [])])) this.coast(p);
  }
  /** Mecanum: sideways by wheel turns (dir 1 = right): front-left and rear-right forward, the others back. */
  strafe(dir, speed, rot) {
    const c = this.ctx;
    const s = this.math(MATH.ABS, this.clampF(speed, -100, 100));
    const fwd = (d) => this.side(s, d * dir);
    const deg = this.arith('MULTIPLY', this.math(MATH.ABS, rot), K(360));
    this.stepMotors([
      { port: c.left, speed: fwd(c.dirLeft) }, { port: c.right, speed: fwd(-c.dirRight) },
      { port: c.leftRear, speed: fwd(-c.dirLeft) }, { port: c.rightRear, speed: fwd(c.dirRight) },
    ], deg, 25, 3000);
    this.stopWheels();
  }
  /** Wait until the motors are done with their degrees, or `ms` (a value) passed. */
  waitIdle(ports, ms) {
    // the busy flag may come up a moment after the step command
    this.sleepMs(K(100));
    const start = this.now();
    const until = this.b.int32();
    this.w.op(OP.ADD32, gv(start), this.i32(ms, 0, 600000), gv(until));
    const loop = this.w.label();
    const done = this.w.label();
    const busy = this.b.int8();
    const t = this.b.int32();
    this.w.place(loop);
    this.w.op(OP.TIMER_READ, gv(t));
    this.w.op(OP.SUB32, gv(until), gv(t), gv(t)); // time left
    const left = this.per('left', () => this.tempF());
    this.w.op(OP.MOVE32_F, gv(t), gv(left));
    this.w.op(OP.JR_LTF, gv(left), lcf(0), done);
    let nos = 0;
    for (const p of ports) nos |= 1 << p;
    this.w.op(OP.OUTPUT_TEST, lc(0), lc(nos), gv(busy));
    this.w.op(OP.JR_NEQ8, gv(busy), lc(0), loop);
    this.w.place(done);
  }
  /** Turn motors by `deg` degrees (a value) with these speeds; the sign of deg gives the direction. */
  stepMotors(list, deg, msPerDeg, msExtra) {
    const d = this.var(this.math(MATH.ABS, deg));
    const skip = this.w.label();
    this.w.op(OP.JR_EQF, gv(d.g), lcf(0), skip);
    // backwards: the speeds change sign (the steps are always positive)
    const go = this.w.label();
    const speeds = list.map(({ speed }) => this.var(speed));
    const signed = speeds.map(() => this.tempF());
    speeds.forEach((s, i) => this.w.op(OP.MOVEF_F, gv(s.g), gv(signed[i])));
    this.w.op(OP.JR_GTEQF, this.f(deg), lcf(0), go);
    speeds.forEach((s, i) => this.w.op(OP.MATH, lc(MATH.NEGATE), gv(s.g), gv(signed[i])));
    this.w.place(go);
    const steps = this.i32(d, 0, 1e9);
    list.forEach(({ port }, i) => this.w.op(OP.OUTPUT_STEP_SPEED, lc(0), lc(1 << port), this.i8({ g: signed[i] }, -100, 100), lc(0), steps, lc(0), lc(1)));
    const ms = this.op2(OP.ADDF, this.op2(OP.MULF, d, K(msPerDeg)), K(msExtra));
    this.waitIdle(list.map((x) => x.port), ms);
    this.w.place(skip);
  }
  wheelDegrees(l, r, deg) {
    const c = this.ctx;
    const list = [{ port: c.left, speed: this.side(l, c.dirLeft) }];
    if (c.right !== c.left) list.push({ port: c.right, speed: this.side(r, c.dirRight) });
    if (this.mecanum) list.push({ port: c.leftRear, speed: this.side(l, c.dirLeft) }, { port: c.rightRear, speed: this.side(r, c.dirRight) });
    this.stepMotors(list, deg, 25, 3000);
    this.stopWheels();
  }
  /** One motor by degrees; power's sign is ignored, the degrees' sign gives the direction. */
  rotate(port, deg, pow) {
    this.stepMotors([{ port, speed: this.math(MATH.ABS, this.side(pow, 1)) }], deg, 20, 2000);
  }

  tone(hz, ms) {
    this.w.op(OP.SOUND, lc(SOUND.TONE), lc(VOLUME), this.i16(hz, 250, 10000), this.i16(ms, 1, 10000));
    this.sleepMs(ms);
  }

  // ---- text on the screen: { p: encoded parameter, cap: bytes it may need with the zero }
  text(b) {
    if (!b) return { p: lcs(''), cap: 1 };
    if (b.type === 'text') {
      const s = brickName(b.getFieldValue('TEXT'), LINE_CHARS);
      return { p: lcs(s), cap: new TextEncoder().encode(s).length + 1 };
    }
    if (b.type === 'text_join') {
      const parts = [];
      for (let i = 0; b.getInput(`ADD${i}`); i++) parts.push(this.text(b.getInputTargetBlock(`ADD${i}`)));
      if (!parts.length) return { p: lcs(''), cap: 1 };
      let acc = parts[0];
      for (const part of parts.slice(1)) {
        // a new buffer each time: the firmware writes the destination while it reads the sources
        const cap = acc.cap + part.cap;
        const out = this.b.str(cap);
        this.w.op(OP.STRINGS, lc(STRINGS.ADD), acc.p, part.p, gv(out));
        acc = { p: gv(out), cap };
      }
      return acc;
    }
    return this.numText(this.expr(b));
  }
  /** A number as text, up to 2 decimals without trailing zeros (as the JS runtime shows it). */
  numText(x) {
    if (isConst(x)) {
      const s = String(Math.round(x.v * 100) / 100);
      return { p: lcs(s), cap: s.length + 1 };
    }
    const r = this.op2(OP.DIVF, this.math(MATH.FLOOR, this.op2(OP.ADDF, this.op2(OP.MULF, x, K(100)), K(0.5))), K(100));
    const cents = this.math(MATH.MOD, this.math(MATH.FLOOR, this.op2(OP.ADDF, this.op2(OP.MULF, this.math(MATH.ABS, r), K(100)), K(0.5))), K(100));
    const out = this.b.str(NUM_TEXT);
    const two = this.w.label();
    const one = this.w.label();
    const done = this.w.label();
    const fmt = (s) => this.w.op(OP.STRINGS, lc(STRINGS.VALUE_FORMATTED), gv(r.g), lcs(s), lc(NUM_TEXT), gv(out));
    const tenth = this.math(MATH.MOD, cents, K(10));
    this.w.op(OP.JR_NEQF, gv(cents.g), lcf(0), one);
    fmt('%.0f');
    this.w.op(OP.JR, done);
    this.w.place(one);
    this.w.op(OP.JR_NEQF, gv(tenth.g), lcf(0), two);
    fmt('%.1f');
    this.w.op(OP.JR, done);
    this.w.place(two);
    fmt('%.2f');
    this.w.place(done);
    return { p: gv(out), cap: NUM_TEXT };
  }
  /** Blocks' dots (100 × 64, y down) → the EV3's 178 × 128 screen, as int16 parameters. */
  screenX(x, axis) {
    const { k, ox, oy } = screenScale(EV3_SCREEN.w, EV3_SCREEN.h);
    const o = axis === 'r' ? 0 : axis === 'x' ? ox : oy;
    if (isConst(x)) return lc(Math.round(o + x.v * k));
    return this.i16(this.op2(OP.ADDF, this.op2(OP.MULF, x, K(k)), K(o)));
  }
  /** A dot, line or circle: xs are values in the blocks' dots. */
  shape(kind, xs) {
    const ax = kind === 'circle' ? ['x', 'y', 'r'] : ['x', 'y', 'x', 'y'];
    const ps = xs.map((x, i) => this.screenX(x, ax[i]));
    const cmd = kind === 'dot' ? DRAW.PIXEL : kind === 'line' ? DRAW.LINE : DRAW.CIRCLE;
    this.w.op(OP.UI_DRAW, lc(cmd), lc(1), ...ps);
    this.w.op(OP.UI_DRAW, lc(DRAW.UPDATE));
    this.screenTouched();
  }
  screenTouched() {
    this.usedScreen = true;
    this.w.op(OP.MOVEF_F, lcf(0), gv((this.line ??= this.b.float())));
  }
  clearScreen() {
    this.w.op(OP.UI_DRAW, lc(DRAW.FILLWINDOW), lc(0), lc(0), lc(0));
  }
  picture(id) {
    this.clearScreen();
    for (const s of fitShapes(pictureShapes(id, SCREEN.w, SCREEN.h), EV3_SCREEN.w, EV3_SCREEN.h)) {
      if (s.kind === 'circle') this.w.op(OP.UI_DRAW, lc(DRAW.CIRCLE), lc(1), lc(s.x), lc(s.y), lc(s.r));
      else this.w.op(OP.UI_DRAW, lc(DRAW.LINE), lc(1), lc(s.x1), lc(s.y1), lc(s.x2), lc(s.y2));
    }
    this.w.op(OP.UI_DRAW, lc(DRAW.UPDATE));
    this.screenTouched();
  }

  /** print: the next of the screen's lines, clearing the screen when it starts again at the top. */
  print(text) {
    const line = (this.line ??= this.b.float());
    const y = this.op2(OP.MULF, { g: line }, K(LINE_PX));
    const y16 = this.b.int16();
    const draw = this.w.label();
    this.w.op(OP.MOVEF_16, gv(y.g), gv(y16));
    this.w.op(OP.JR_NEQF, gv(line), lcf(0), draw);
    this.w.op(OP.UI_DRAW, lc(DRAW.FILLWINDOW), lc(0), lc(0), lc(0));
    this.w.place(draw);
    this.usedScreen = true;
    this.w.op(OP.UI_DRAW, lc(DRAW.TEXT), lc(1), lc(0), gv(y16), text.p);
    this.w.op(OP.UI_DRAW, lc(DRAW.UPDATE));
    const keep = this.w.label();
    this.w.op(OP.ADDF, gv(line), lcf(1), gv(line));
    this.w.op(OP.JR_LTF, gv(line), lcf(SCREEN_LINES), keep);
    this.w.op(OP.MOVEF_F, lcf(0), gv(line));
    this.w.place(keep);
  }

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
      case 'nxt_strafe':
        if (!this.mecanum) return void this.unsupported.add(b.type);
        this.strafe(Number(f('DIR')) < 0 ? -1 : 1, this.input(b, 'SPEED', 50), this.input(b, 'ROT', 1));
        return;
      case 'nxt_drive': if (tank()) { const s = speed(); this.tracks(s, s); } return;
      case 'nxt_tracks': if (tank()) this.tracks(this.input(b, 'LEFT'), this.input(b, 'RIGHT')); return;
      case 'nxt_stop': this.stopWheels(); return;
      case 'nxt_drive_for':
      case 'nxt_turn_for': {
        if (!tank()) return;
        const s = speed();
        this.tracks(s, b.type === 'nxt_turn_for' ? neg(s) : s);
        this.sleepMs(this.arith('MULTIPLY', this.input(b, 'SECS', 1), K(1000)));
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
        const s = this.clampF(st, -100, 100);
        const inner = this.op2(OP.MULF, sp, this.op2(OP.SUBF, K(1), this.op2(OP.DIVF, this.math(MATH.ABS, s), K(50))));
        const L = this.var(sp);
        const R = this.var(sp);
        const Lv = this.tempF();
        const Rv = this.tempF();
        this.w.op(OP.MOVEF_F, gv(L.g), gv(Lv));
        this.w.op(OP.MOVEF_F, gv(R.g), gv(Rv));
        const right = this.w.label();
        const go = this.w.label();
        this.w.op(OP.JR_LTF, gv(s.g), lcf(0), right);
        this.w.op(OP.MOVEF_F, gv(inner.g), gv(Rv));
        this.w.op(OP.JR, go);
        this.w.place(right);
        this.w.op(OP.MOVEF_F, gv(inner.g), gv(Lv));
        this.w.place(go);
        this.tracks({ g: Lv }, { g: Rv });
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
      case 'nxt_motor_reset': this.w.op(OP.OUTPUT_CLR_COUNT, lc(0), lc(1 << Number(f('PORT')))); return;

      case 'nxt_wait': this.sleepMs(this.arith('MULTIPLY', this.input(b, 'SECS', 1), K(1000))); return;
      case 'nxt_wait_until': {
        const loop = this.w.label();
        this.w.place(loop);
        this.cond(b.getInputTargetBlock('COND'), loop, false);
        return;
      }
      case 'nxt_forever': return this.loop(b, null);
      case 'controls_repeat_ext': {
        const n = this.var(this.input(b, 'TIMES', 10));
        const left = this.tempF();
        this.w.op(OP.MOVEF_F, gv(n.g), gv(left));
        return this.loop(b, (end) => {
          this.w.op(OP.JR_LTEQF, gv(left), lcf(0), end);
          this.w.op(OP.SUBF, gv(left), lcf(1), gv(left));
        });
      }
      case 'controls_whileUntil':
        return this.loop(b, (end) => this.cond(b.getInputTargetBlock('BOOL'), end, f('MODE') === 'UNTIL'));
      case 'controls_for': {
        const v = this.variable(f('VAR'));
        const to = this.tempF();
        const step = this.tempF();
        this.w.op(OP.MOVEF_F, this.f(this.input(b, 'FROM', 1)), gv(v));
        this.w.op(OP.MOVEF_F, this.f(this.input(b, 'TO', 10)), gv(to));
        this.w.op(OP.MATH, lc(MATH.ABS), this.f(this.input(b, 'BY', 1)), gv(step));
        const up = this.w.label();
        this.w.op(OP.JR_LTEQF, gv(v), gv(to), up);
        this.w.op(OP.MATH, lc(MATH.NEGATE), gv(step), gv(step));
        this.w.place(up);
        return this.loop(b, (end) => {
          const down = this.w.label();
          const ok = this.w.label();
          this.w.op(OP.JR_LTF, gv(step), lcf(0), down);
          this.w.op(OP.JR_GTF, gv(v), gv(to), end);
          this.w.op(OP.JR, ok);
          this.w.place(down);
          this.w.op(OP.JR_LTF, gv(v), gv(to), end);
          this.w.place(ok);
        }, () => this.w.op(OP.ADDF, gv(v), gv(step), gv(v)));
      }
      case 'controls_flow_statements': {
        const l = this.loops[this.loops.length - 1];
        if (!l) return;
        this.w.op(OP.JR, f('FLOW') === 'BREAK' ? l.end : l.next);
        return;
      }
      case 'controls_if': {
        const end = this.w.label();
        for (let i = 0; b.getInput(`IF${i}`); i++) {
          const next = this.w.label();
          this.cond(b.getInputTargetBlock(`IF${i}`), next, false);
          this.stack(b.getInputTargetBlock(`DO${i}`));
          this.w.op(OP.JR, end);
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
        this.w.op(OP.MOVEF_F, this.f(this.input(b, 'VALUE')), gv(this.variable(f('VAR'))));
        return;
      }
      case 'math_change': {
        const v = this.variable(f('VAR'));
        this.w.op(OP.ADDF, gv(v), this.f(this.input(b, 'DELTA', 1)), gv(v));
        return;
      }

      case 'nxt_sound_file': {
        // a .rsf of the Zibrick project (the Sound tab puts recorded sounds there); lms2012 wants no extension
        const name = String(f('FILE')).replace(/[^\w.-]/g, '').replace(/\.\w+$/, '');
        this.w.op(OP.SOUND, lc(SOUND.PLAY), lc(VOLUME), lcs(`${PROJECTS}Zibrick/${name}`));
        this.w.op(OP.SOUND_READY);
        return;
      }
      case 'nxt_tone': this.tone(this.input(b, 'HZ', 440), this.input(b, 'MS', 300)); return;
      case 'nxt_note': {
        let hz = 0;
        try {
          hz = noteToHz(String(f('NOTE')));
        } catch {}
        if (hz) this.tone(K(hz), this.input(b, 'MS', 300));
        else this.sleepMs(this.input(b, 'MS', 300));
        return;
      }
      case 'nxt_say': {
        // the brick has no voice: the text stays in the middle of a clear screen
        const t = this.text(b.getInputTargetBlock('TEXT'));
        this.w.op(OP.UI_DRAW, lc(DRAW.FILLWINDOW), lc(0), lc(0), lc(0));
        this.usedScreen = true;
        this.w.op(OP.UI_DRAW, lc(DRAW.TEXT), lc(1), lc(0), lc(60), t.p);
        this.w.op(OP.UI_DRAW, lc(DRAW.UPDATE));
        this.w.op(OP.MOVEF_F, lcf(0), gv((this.line ??= this.b.float())));
        return;
      }
      case 'nxt_print': this.print(this.text(b.getInputTargetBlock('TEXT'))); return;
      case 'nxt_screen_picture': this.picture(f('PIC')); return;
      case 'nxt_screen_line': this.shape('line', ['X1', 'Y1', 'X2', 'Y2'].map((n) => this.input(b, n, 0))); return;
      case 'nxt_screen_circle': this.shape('circle', [['X', 50], ['Y', 32], ['R', 20]].map(([n, d]) => this.input(b, n, d))); return;
      case 'nxt_screen_dot': this.shape('dot', [['X', 50], ['Y', 32]].map(([n, d]) => this.input(b, n, d))); return;
      case 'nxt_screen_clear':
        this.clearScreen();
        this.w.op(OP.UI_DRAW, lc(DRAW.UPDATE));
        this.screenTouched();
        return;
      case 'nxt_timer_reset': this.w.op(OP.TIMER_READ, gv(this.timerStart)); return;

      case 'procedures_callnoreturn': this.call(b, false); return;
      case 'procedures_ifreturn': {
        const fn = this.inlining[this.inlining.length - 1];
        if (!fn) return;
        const skip = this.w.label();
        this.cond(b.getInputTargetBlock('CONDITION'), skip, false);
        if (fn.result != null && b.getInput('VALUE')) this.w.op(OP.MOVEF_F, this.f(this.input(b, 'VALUE')), gv(fn.result));
        this.w.op(OP.JR, fn.end);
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
    this.w.op(OP.JR, top);
    this.w.place(end);
  }

  /** User functions are written out where they are called. */
  call(b, wantResult) {
    const name = b.getFieldValue('NAME');
    const def = Blockly.Procedures.getDefinition(name, b.workspace);
    if (!def || !def.isEnabled()) return K(0);
    if (this.inlining.length > 8 || this.inlining.some((x) => x.def === def)) {
      this.unsupported.add('recursion');
      return K(0);
    }
    const params = def.getVarModels?.() ?? [];
    const args = params.map((_, i) => this.var(this.input(b, `ARG${i}`)));
    params.forEach((m, i) => this.w.op(OP.MOVEF_F, gv(args[i].g), gv(this.variable(m.getId()))));
    const fn = { def, end: this.w.label(), result: wantResult ? this.tempF() : null };
    this.inlining.push(fn);
    this.stack(def.getInputTargetBlock('STACK'));
    if (fn.result != null && def.getInput('RETURN')) this.w.op(OP.MOVEF_F, this.f(this.input(def, 'RETURN')), gv(fn.result));
    this.inlining.pop();
    this.w.place(fn.end);
    return fn.result != null ? { g: fn.result } : K(0);
  }

  // ---- the program
  compile(workspace) {
    const hats = workspace.getTopBlocks(true).filter((b) => b.type === 'nxt_start' && b.isEnabled());
    for (const b of workspace.getAllBlocks(false)) {
      const kind = sensorOf(b);
      if (!kind || !b.isEnabled()) continue;
      const port = Number(b.getFieldValue('PORT'));
      if (!this.sensors.has(port)) this.sensors.set(port, kind);
    }
    const main = this.b.thread(); // object 1; its code is written after the start blocks
    this.timerStart = this.b.int32();
    const blocks = hats.map((hat) => {
      const w = this.b.block();
      this.w = w;
      this.stack(hat.getInputTargetBlock('DO'));
      w.op(OP.OBJECT_END);
      return w;
    });
    this.w = main;
    // globals are not promised to start at zero
    for (const g of this.vars.values()) main.op(OP.MOVEF_F, lcf(0), gv(g));
    if (this.line != null) main.op(OP.MOVEF_F, lcf(0), gv(this.line));
    main.op(OP.TIMER_READ, gv(this.timerStart));
    // each sensor in its mode, then wait for valid data
    for (const [port, kind] of this.sensors) {
      const t = this.tempF();
      main.op(OP.INPUT_READSI, lc(0), lc(port), lc(0), lc(MODE[kind]), gv(t));
      main.op(OP.INPUT_READY, lc(0), lc(port));
    }
    for (const w of blocks) main.op(OP.OBJECT_TRIG, lc(w.id));
    for (const w of blocks) main.op(OP.OBJECT_WAIT, lc(w.id));
    main.op(OP.OUTPUT_PRG_STOP);
    if (this.usedScreen) this.sleepMs(K(SHOW_END_MS));
    main.op(OP.OBJECT_END);
    return { bytes: this.b.build(), starts: hats.length, unsupported: [...this.unsupported] };
  }
}

/**
 * Compile the workspace to an EV3 program. context: robot wheels (left, right, dirLeft, dirRight,
 * wheel, axle, actionMotor, car) and the kit's light threshold.
 * Returns { bytes: Uint8Array, starts, unsupported: [block types or reasons] }.
 */
export function compileRbf(workspace, context = {}) {
  return new Compiler({ ...DEFAULTS, ...context }).compile(workspace);
}

/** A file name for the EV3 (its menu shows the name without .rbf). */
export function rbfName(project) {
  const base = brickName(project, 24).replace(/[^\w\- ]/g, '').trim();
  return `${base || 'ZiBrick'}.rbf`;
}
