import { describe, it, expect } from 'vitest';
import { FIELD_ROBOTS, clearField } from '../src/lib/simulator.js';
import * as Blockly from 'blockly/core';
import { RxeBuilder, RxeVm, TC, OP, OUT, IN, SYS, parseRxe } from '../src/lib/rxe.js';
import { compileRxe, rxeName } from '../src/features/blocks/nxtcode.js';
import { applyBlocklyLocale } from '../src/features/blocks/blocks.js';

const hex = (s) => Uint8Array.from(s.replace(/\s+/g, '').match(/../g).map((h) => parseInt(h, 16)));

describe('RXE builder', () => {
  it('writes the example program of the LEGO specification byte for byte', () => {
    // "Example Program: Adding Scalar Numbers", NXT Executable File Specification p. 29
    const b = new RxeBuilder();
    const dest = b.scalar(TC.SLONG);
    const s1 = b.scalar(TC.SLONG, 5000);
    const s2 = b.scalar(TC.UBYTE, 1);
    const w = b.clump();
    w.op(OP.ADD, [dest, s1, s2]);
    w.finish();
    expect(Array.from(b.build())).toEqual(
      Array.from(
        hex(`4D69 6E64 7374 6F72 6D73 4E58 5400 0005
             0300 1600 0C00 0F00 0500 0A00 0000 0000
             0C00 0100 0700 0601 0000 0600 0400 0100
             0800 8813 0000 010C 000A 0001 00FF FFFF
             FFFF 0000 0000 0080 0000 0100 0200 2A60
             FFFF FFFF`),
      ),
    );
  });

  it('arrays get dope vectors; the VM reads them back', () => {
    const b = new RxeBuilder();
    const a = b.string('Hi');
    const e = b.bytes();
    const c = b.cluster([TC.SBYTE, [TC.SWORD, TC.SWORD], 'bytes', TC.ULONG]);
    const w = b.clump();
    w.op(OP.STRCAT, [e, a, a]);
    w.op(OP.MOV, [c.f[2], e]);
    w.finish();
    const p = parseRxe(b.build());
    expect(p.h.dynOffset).toBe(6); // static defaults: only the dope vector indexes of the 3 arrays
    const vm = new RxeVm(b.build(), fakeIo().io);
    vm.run();
    expect(vm.text(e)).toBe('HiHi');
    expect(vm.text(c.f[2])).toBe('HiHi');
  });
});

/** A brick for the VM: motors, sensors, syscalls, a clock that moves 1 ms per 50 instructions. */
function fakeIo({ touch = 0, distance = 40 } = {}) {
  const st = { t: 0, motors: [0, 1, 2].map(() => ({ speed: 0, mode: 0, run: 0, limit: 0, tacho: 0, rot: 0, pend: {} })), log: [], screen: [], tones: [], inputs: [{}, {}, {}, {}] };
  const io = {
    tick: () => st.t,
    setOut(port, prop, v) {
      const m = st.motors[port];
      if (prop === OUT.FLAGS) {
        if (v & 0x40) m.rot = 0;
        if (v & 0x07) {
          Object.assign(m, m.pend);
          if (v & 0x04) m.tacho = 0;
          st.log.push({ t: st.t, port, speed: m.run ? m.speed : 0, limit: m.limit, mode: m.mode });
        }
        m.pend = {};
      } else m.pend[{ [OUT.SPEED]: 'speed', [OUT.MODE]: 'mode', [OUT.RUN_STATE]: 'run', [OUT.TACH_LIMIT]: 'limit' }[prop] ?? `p${prop}`] = v;
    },
    getOut(port, prop) {
      const m = st.motors[port];
      if (prop === OUT.RUN_STATE) return m.run;
      if (prop === OUT.ROTATION_COUNT) return m.rot;
      return 0;
    },
    setIn(port, prop, v) {
      st.inputs[port][prop] = v;
    },
    getIn(port, prop) {
      if (prop === IN.INVALID) return 0;
      if (prop === IN.SCALED) return st.inputs[port][IN.TYPE] === 1 ? touch : 50;
      return 0;
    },
    syscall(id, a) {
      if (id === SYS.DRAW_TEXT) st.screen.push({ text: a.text(2), y: a.get(1)[1], clear: a.get(3) });
      else if (id === SYS.SOUND_PLAY_TONE) st.tones.push([a.get(1), a.get(2)]);
      else if (id === SYS.LS_WRITE) a.set(0, 0);
      else if (id === SYS.LS_CHECK_STATUS) a.set(0, 0);
      else if (id === SYS.LS_READ) {
        a.setBytes(2, [distance]);
        a.set(0, 0);
      } else if (id === SYS.RANDOM) a.set(0, 1234);
      else if (id === SYS.SOUND_GET_STATE) a.set(1, 0);
    },
  };
  return { st, io };
}

/** Run a program; motors with a limit turn 1° per ms. */
function runVm(bytes, opts, maxMs = 20000) {
  const { st, io } = fakeIo(opts);
  const vm = new RxeVm(bytes, io);
  while (st.t < maxMs && vm.run(50)) {
    st.t++;
    for (const m of st.motors) {
      if (!m.run || !m.speed) continue;
      m.rot += Math.sign(m.speed);
      m.tacho += 1;
      if (m.limit && m.tacho >= m.limit) m.run = 0;
    }
  }
  return { st, vm, ended: vm.finished };
}

const n = (v) => ({ shadow: { type: 'math_number', fields: { NUM: v } } });
const t = (v) => ({ shadow: { type: 'text', fields: { TEXT: v } } });
const build = (blocks, variables) => {
  const ws = new Blockly.Workspace();
  Blockly.serialization.workspaces.load({ blocks: { blocks }, variables }, ws);
  return ws;
};
const chain = (...list) => {
  for (let i = list.length - 2; i >= 0; i--) list[i] = { ...list[i], next: { block: list[i + 1] } };
  return list[0];
};
const start = (...list) => ({ type: 'nxt_start', inputs: { DO: { block: chain(...list) } } });

describe('blocks → NXT program', () => {
  it('drives for 0.5 s, then stops', async () => {
    await applyBlocklyLocale('en');
    const ws = build([start({ type: 'nxt_drive_for', fields: { DIR: '1' }, inputs: { SPEED: n(60), SECS: n(0.5) } })]);
    const { bytes, unsupported, starts } = compileRxe(ws, { left: 1, right: 2 });
    expect(starts).toBe(1);
    expect(unsupported).toEqual([]);
    const { st, ended } = runVm(bytes);
    expect(ended).toBe(true);
    const b = st.log.filter((e) => e.port === 1);
    expect(b[0].speed).toBe(60);
    expect(b[1].speed).toBe(0);
    expect(b[1].t - b[0].t).toBeGreaterThanOrEqual(500);
    expect(b[1].t - b[0].t).toBeLessThan(520);
    expect(st.log.find((e) => e.port === 2).speed).toBe(60);
  });

  it('turns by degrees with the wheel size, waits for the motors', async () => {
    const ws = build([start({ type: 'nxt_turn_deg', fields: { DIR: '1' }, inputs: { ANGLE: n(90), SPEED: n(50) } })]);
    const { bytes } = compileRxe(ws, { left: 1, right: 2, wheel: 5.6, axle: 11.2 });
    const { st } = runVm(bytes);
    const [l, r] = [st.log.find((e) => e.port === 1), st.log.find((e) => e.port === 2)];
    expect(l).toMatchObject({ speed: 50, limit: 180 });
    expect(r).toMatchObject({ speed: -50, limit: 180 });
    const stop = st.log.filter((e) => e.port === 1)[1];
    expect(stop.speed).toBe(0);
    expect(stop.t).toBeGreaterThanOrEqual(180);
  });

  it('numbers with fractions, loops, printing', async () => {
    const ws = build(
      [
        start(
          { type: 'variables_set', fields: { VAR: { id: 'x' } }, inputs: { VALUE: { block: { type: 'math_arithmetic', fields: { OP: 'DIVIDE' }, inputs: { A: n(7), B: { block: { type: 'math_number', fields: { NUM: 2 } } } } } } } },
          { type: 'controls_repeat_ext', inputs: { TIMES: n(3), DO: { block: { type: 'math_change', fields: { VAR: { id: 'x' } }, inputs: { DELTA: n(0.25) } } } } },
          { type: 'nxt_print', inputs: { TEXT: { block: { type: 'variables_get', fields: { VAR: { id: 'x' } } } } } },
          { type: 'nxt_print', inputs: { TEXT: { block: { type: 'text_join', extraState: { itemCount: 2 }, inputs: { ADD0: t('n='), ADD1: { block: { type: 'math_arithmetic', fields: { OP: 'MULTIPLY' }, inputs: { A: { block: { type: 'variables_get', fields: { VAR: { id: 'x' } } } }, B: n(-2) } } } } } } } },
        ),
      ],
      [{ name: 'x', id: 'x' }],
    );
    const { bytes, unsupported } = compileRxe(ws);
    expect(unsupported).toEqual([]);
    const { st } = runVm(bytes);
    expect(st.screen.map((s) => s.text)).toEqual(['4.25', 'n=-8.5']);
    expect(st.screen[0]).toMatchObject({ y: 56, clear: 1 });
    expect(st.screen[1]).toMatchObject({ y: 48, clear: 0 });
  });

  it('sensors, if / else, wait until, user functions', async () => {
    const ws = build([
      { type: 'procedures_defreturn', fields: { NAME: 'twice' }, extraState: { params: [{ name: 'v', id: 'v' }] }, inputs: { RETURN: { block: { type: 'math_arithmetic', fields: { OP: 'MULTIPLY' }, inputs: { A: { block: { type: 'variables_get', fields: { VAR: { id: 'v' } } } }, B: n(2) } } } } },
      start(
        { type: 'nxt_wait_until', inputs: { COND: { block: { type: 'logic_compare', fields: { OP: 'LT' }, inputs: { A: { block: { type: 'nxt_distance', fields: { PORT: '3' } } }, B: n(50) } } } } },
        {
          type: 'controls_if', extraState: { hasElse: true },
          inputs: {
            IF0: { block: { type: 'nxt_touch', fields: { PORT: '0' } } },
            DO0: { block: { type: 'nxt_say', inputs: { TEXT: t('pressed') } } },
            ELSE: { block: { type: 'nxt_say', inputs: { TEXT: { block: { type: 'procedures_callreturn', extraState: { name: 'twice', params: ['v'] }, inputs: { ARG0: { block: { type: 'nxt_distance', fields: { PORT: '3' } } } } } } } } },
          },
        },
      ),
    ], [{ name: 'v', id: 'v' }]);
    const { bytes, unsupported } = compileRxe(ws);
    expect(unsupported).toEqual([]);
    expect(runVm(bytes, { touch: 1 }).st.screen.map((s) => s.text)).toEqual(['pressed']);
    expect(runVm(bytes, { touch: 0, distance: 21 }).st.screen.map((s) => s.text)).toEqual(['42']);
    // the sensors were set up: touch on 1, ultrasonic (I2C, 9 V) on 4
    expect(runVm(bytes).st.inputs[0][IN.TYPE]).toBe(1);
    expect(runVm(bytes).st.inputs[3][IN.TYPE]).toBe(0x0b);
  });

  it('two start blocks run side by side; tones', async () => {
    const ws = build([
      start({ type: 'nxt_forever', inputs: { DO: { block: { type: 'nxt_motor_on', fields: { PORT: '0' }, inputs: { POWER: n(30) } } } } }),
      start({ type: 'nxt_tone', inputs: { HZ: n(440), MS: n(100) } }, { type: 'nxt_note', fields: { NOTE: 'A5' }, inputs: { MS: n(50) } }),
    ]);
    const { bytes } = compileRxe(ws);
    const { st, ended } = runVm(bytes, {}, 1000);
    expect(ended).toBe(false); // forever
    expect(st.tones).toEqual([[440, 100], [880, 50]]);
    expect(st.log.some((e) => e.port === 0 && e.speed === 30)).toBe(true);
  });

  it('lists blocks the brick cannot run', async () => {
    const ws = build([start({ type: 'nxt_mail_send', fields: { BOX: '1' }, inputs: { TEXT: t('x') } }, { type: 'nxt_stop' })]);
    const { bytes, unsupported } = compileRxe(ws);
    expect(unsupported).toEqual(['nxt_mail_send']);
    expect(runVm(bytes).ended).toBe(true);
  });

  it('file names', () => {
    expect(rxeName('Квадрат')).toBe('Kvadrat.rxe');
    expect(rxeName('My very long program name')).toBe('My very long pr.rxe');
    expect(rxeName('***')).toBe('ZiBrick.rxe');
  });
});

describe('NXT simulator runs uploaded programs', () => {
  it('upload, start: the simulated robot drives, the program ends by itself', async () => {
    const { Nxt } = await import('../src/lib/nxt.js');
    const { SimTransport } = await import('../src/lib/simulator.js');
    clearField();
    const nxt = new Nxt(new SimTransport());
    await nxt.connect();
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(
      { blocks: { blocks: [{ type: 'nxt_start', inputs: { DO: { block: { type: 'nxt_drive_for', fields: { DIR: '1' }, inputs: { SPEED: { shadow: { type: 'math_number', fields: { NUM: 80 } } }, SECS: { shadow: { type: 'math_number', fields: { NUM: 0.3 } } } } } } } }] } },
      ws,
    );
    const { bytes } = compileRxe(ws, { left: 1, right: 2 });
    await nxt.uploadFile('Go.rxe', bytes);
    const brick = FIELD_ROBOTS.get(1);
    const x0 = brick.robot.x;
    await nxt.startProgram('Go.rxe');
    await new Promise((r) => setTimeout(r, 150));
    expect(await nxt.getCurrentProgramName()).toBe('Go.rxe');
    await new Promise((r) => setTimeout(r, 400));
    expect(brick.robot.x).toBeGreaterThan(x0 + 5);
    expect(brick.programError).toBe(null);
    expect(await nxt.getCurrentProgramName()).toBe(null);
    await nxt.disconnect();
    clearField();
  });
});

describe('NXT numbers that a real brick would get wrong', () => {
  it('negative fractions, padding, products and quotients of big numbers, rounding down negatives', () => {
    const v = (id) => ({ block: { type: 'variables_get', fields: { VAR: { id } } } });
    const set = (id, value) => ({ type: 'variables_set', fields: { VAR: { id } }, inputs: { VALUE: value } });
    const ar = (op, a, b) => ({ block: { type: 'math_arithmetic', fields: { OP: op }, inputs: { A: a, B: b } } });
    const pr = (value) => ({ type: 'nxt_print', inputs: { TEXT: value } });
    const ws = build(
      [
        start(
          set('a', n(-0.5)),
          set('b', n(1.05)),
          set('c', n(3000)),
          set('d', n(2)),
          pr(v('a')),
          pr(v('b')),
          pr(ar('MULTIPLY', v('a'), v('a'))),
          pr(ar('MULTIPLY', v('c'), n(1.5))),
          pr(ar('DIVIDE', v('c'), v('d'))),
          pr(ar('MULTIPLY', v('b'), v('d'))),
          pr({ block: { type: 'math_round', fields: { OP: 'ROUNDDOWN' }, inputs: { NUM: ar('MINUS', v('a'), n(1001)) } } }),
          pr({ block: { type: 'math_round', fields: { OP: 'ROUND' }, inputs: { NUM: v('a') } } }),
        ),
      ],
      ['a', 'b', 'c', 'd'].map((id) => ({ name: id, id })),
    );
    const { bytes, unsupported } = compileRxe(ws);
    expect(unsupported).toEqual([]);
    const { st } = runVm(bytes);
    expect(st.screen.map((s) => s.text)).toEqual(['-0.5', '1.05', '0.25', '4500', '1500', '2.1', '-1002', '0']);
  });

  it('motors are speed-regulated (REGULATED bit with REG_MODE)', () => {
    const ws = build([start({ type: 'nxt_drive_for', fields: { DIR: '1' }, inputs: { SPEED: n(30), SECS: n(0.1) } })]);
    const { st } = runVm(compileRxe(ws, { left: 1, right: 2 }).bytes);
    expect(st.log[0].mode & 0x04).toBe(0x04);
  });
});
