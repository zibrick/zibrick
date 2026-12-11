import { describe, it, expect } from 'vitest';
import { FIELD_ROBOTS, clearField } from '../src/lib/simulator.js';
import * as Blockly from 'blockly/core';
import { RbfBuilder, RbfVm, OP, DRAW, parseRbf, lc, lcf, lcs, gv } from '../src/lib/rbf.js';
import { compileRbf, rbfName } from '../src/features/blocks/ev3code.js';
import { applyBlocklyLocale } from '../src/features/blocks/blocks.js';

describe('RBF builder', () => {
  it('writes the image header, object headers and jumps from the end of the instruction', () => {
    const b = new RbfBuilder();
    const x = b.int8();
    const w = b.thread();
    const top = w.label();
    w.place(top);
    w.op(OP.MOVE8_8, lc(5), gv(x)); // 3 bytes
    w.op(OP.JR, top); // 4 bytes: offset −7
    w.op(OP.OBJECT_END);
    const bytes = b.build();
    const h = parseRbf(bytes);
    expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe('LEGO');
    expect(h).toMatchObject({ size: bytes.length, version: 104, globals: 4 });
    expect(h.objects).toEqual([{ id: 1, ip: 28, owner: 0, triggers: 0, locals: 0 }]);
    expect(Array.from(bytes.subarray(28, 36))).toEqual([0x30, 0x05, 0x60, 0x40, 0x82, 0xf9, 0xff, 0x0a]);
    expect(bytes.length % 4).toBe(0);
  });

  it('parameter forms', () => {
    expect(lc(-31)).toEqual([0x21]);
    expect(lc(100)).toEqual([0x81, 100]);
    expect(lc(1000)).toEqual([0x82, 0xe8, 0x03]);
    expect(lcf(1)).toEqual([0x83, 0, 0, 0x80, 0x3f]);
    expect(lcs('Hi')).toEqual([0x84, 0x48, 0x69, 0]);
    expect(gv(4)).toEqual([0x64]);
    expect(gv(40)).toEqual([0xe1, 40]);
    expect(gv(300)).toEqual([0xe2, 0x2c, 0x01]);
  });

  it('the VM refuses a float parameter given as a short integer constant', () => {
    const b = new RbfBuilder();
    const f = b.float();
    const w = b.thread();
    w.op(OP.ADDF, lc(2), lcf(1), gv(f));
    w.op(OP.OBJECT_END);
    expect(() => new RbfVm(b.build(), fakeIo().io).run()).toThrow(/LCF/);
  });
});

/** An EV3 for the VM: motors, sensors, screen, a clock that moves 1 ms per 20 instructions. */
function fakeIo({ touch = 0, distance = 40, color = 0 } = {}) {
  const st = { t: 0, n: 0, motors: [0, 1, 2, 3].map(() => ({ speed: 0, steps: 0, count: 0, busyUntil: 0 })), log: [], screen: [], tones: [] };
  const io = {
    tick: () => st.t,
    outputSpeed: (p, v) => (st.motors[p].speed = v),
    outputPower: (p, v) => (st.motors[p].speed = v),
    outputStart: (p) => st.log.push({ t: st.t, port: p, speed: st.motors[p].speed }),
    outputStop: (p) => {
      if (st.motors[p].speed) st.log.push({ t: st.t, port: p, speed: 0 });
      st.motors[p].speed = 0;
    },
    outputStep: (p, speed, steps) => {
      Object.assign(st.motors[p], { speed, steps, busyUntil: st.t + steps });
      st.log.push({ t: st.t, port: p, speed, steps });
    },
    outputBusy: (p) => st.t < st.motors[p].busyUntil,
    getCount: (p) => st.motors[p].count,
    clrCount: (p) => (st.motors[p].count = 0),
    readSi: (port, mode) => (port === 0 ? touch : port === 3 ? distance : port === 2 && mode === 2 ? color : 50),
    tone: (hz, ms) => st.tones.push({ t: st.t, hz, ms }),
    soundBusy: () => false,
    stopSound: () => {},
    drawText: (x, y, text) => st.screen.push({ x, y, text }),
    fill: () => st.screen.push({ clear: true }),
    update: () => {},
    battery: () => 7.9,
  };
  return { st, io };
}

function runVm(bytes, opts, maxMs = 30000) {
  const { st, io } = fakeIo(opts);
  const vm = new RbfVm(bytes, io);
  while (st.t < maxMs && vm.run(20)) st.t += 1;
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
const v = (id) => ({ block: { type: 'variables_get', fields: { VAR: { id } } } });
const set = (id, value) => ({ type: 'variables_set', fields: { VAR: { id } }, inputs: { VALUE: value } });
const ar = (op, a, b) => ({ block: { type: 'math_arithmetic', fields: { OP: op }, inputs: { A: a, B: b } } });
const pr = (value) => ({ type: 'nxt_print', inputs: { TEXT: value } });

describe('blocks → EV3 program', () => {
  it('drives for 0.5 s with regulated speed, then stops; the program ends', async () => {
    await applyBlocklyLocale('en');
    const ws = build([start({ type: 'nxt_drive_for', fields: { DIR: '1' }, inputs: { SPEED: n(60), SECS: n(0.5) } })]);
    const { bytes, unsupported, starts } = compileRbf(ws, { left: 1, right: 2 });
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

  it('turns by degrees with the wheel size and waits for the motors', () => {
    const ws = build([start({ type: 'nxt_turn_deg', fields: { DIR: '1' }, inputs: { ANGLE: n(90), SPEED: n(50) } })]);
    const { st } = runVm(compileRbf(ws, { left: 1, right: 2, wheel: 5.6, axle: 11.2 }).bytes);
    const steps = st.log.filter((e) => e.steps);
    expect(steps).toEqual([expect.objectContaining({ port: 1, speed: 50, steps: 180 }), expect.objectContaining({ port: 2, speed: -50, steps: 180 })]);
    const stop = st.log.find((e) => e.port === 1 && e.speed === 0);
    expect(stop.t).toBeGreaterThanOrEqual(180);
  });

  it('backwards by wheel turns: speeds change sign, steps stay positive', () => {
    const ws = build([start({ type: 'nxt_drive_rot', fields: { DIR: '-1' }, inputs: { ROT: n(1), SPEED: n(40) } })]);
    const { st } = runVm(compileRbf(ws, { left: 1, right: 2 }).bytes);
    expect(st.log.filter((e) => e.steps).map((e) => [e.speed, e.steps])).toEqual([[-40, 360], [-40, 360]]);
  });

  it('numbers: floats, text, rounding like the JS runtime', () => {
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
          pr({ block: { type: 'text_join', extraState: { itemCount: 3 }, inputs: { ADD0: t('x='), ADD1: v('d'), ADD2: t('!') } } }),
          pr({ block: { type: 'math_round', fields: { OP: 'ROUND' }, inputs: { NUM: ar('MINUS', v('d'), n(4.5)) } } }),
          pr({ block: { type: 'math_modulo', inputs: { DIVIDEND: v('c'), DIVISOR: n(7) } } }),
        ),
      ],
      ['a', 'b', 'c', 'd'].map((id) => ({ name: id, id })),
    );
    const { bytes, unsupported } = compileRbf(ws);
    expect(unsupported).toEqual([]);
    const { st } = runVm(bytes);
    expect(st.screen.filter((s) => s.text != null).map((s) => s.text)).toEqual(['-0.5', '1.05', '0.25', '4500', '1500', 'x=2!', '-2', '4']);
    expect(st.screen[0]).toEqual({ clear: true });
    expect(st.screen[1]).toMatchObject({ x: 0, y: 0 });
    expect(st.screen[2]).toMatchObject({ y: 12 });
  });

  it('sensors, conditions and a loop; parallel start blocks', () => {
    const ws = build([
      start({
        type: 'controls_if',
        extraState: { hasElse: true },
        inputs: {
          IF0: { block: { type: 'logic_compare', fields: { OP: 'LT' }, inputs: { A: { block: { type: 'nxt_distance', fields: { PORT: '3' } } }, B: n(30) } } },
          DO0: { block: pr(t('near')) },
          ELSE: { block: pr(t('far')) },
        },
      }),
      start({ type: 'controls_repeat_ext', inputs: { TIMES: n(3), DO: { block: { type: 'nxt_tone', inputs: { HZ: n(440), MS: n(100) } } } } }),
    ]);
    const { bytes, starts } = compileRbf(ws);
    expect(starts).toBe(2);
    const near = runVm(bytes, { distance: 20 });
    expect(near.ended).toBe(true);
    expect(near.st.screen.filter((s) => s.text).map((s) => s.text)).toEqual(['near']);
    expect(near.st.tones.map((x) => x.hz)).toEqual([440, 440, 440]);
    expect(near.st.tones[2].t).toBeGreaterThanOrEqual(200);
    expect(runVm(bytes, { distance: 80 }).st.screen.filter((s) => s.text).map((s) => s.text)).toEqual(['far']);
  });

  it('a color and the timer', () => {
    const ws = build([
      start(
        { type: 'nxt_wait', inputs: { SECS: n(0.3) } },
        pr({ block: { type: 'logic_compare', fields: { OP: 'GTE' }, inputs: { A: { block: { type: 'nxt_timer' } }, B: n(0.3) } } }),
        pr({ block: { type: 'nxt_color_is', fields: { PORT: '2', COLOR: '5' } } }),
      ),
    ]);
    const { st } = runVm(compileRbf(ws).bytes, { color: 5 });
    expect(st.screen.filter((s) => s.text).map((s) => s.text)).toEqual(['1', '1']);
  });

  it('screen text in ASCII, random with from > to, variables start at 0, the screen stays after the end', () => {
    const ws = build(
      [start(pr(t('Привет, робот!')), pr(v('x')), pr({ block: { type: 'math_random_int', inputs: { FROM: n(10), TO: n(8) } } }))],
      [{ name: 'x', id: 'x' }],
    );
    const { st, vm } = runVm(compileRbf(ws).bytes);
    const out = st.screen.filter((s) => s.text != null).map((s) => s.text);
    expect(out.slice(0, 2)).toEqual(['Privet, robot!', '0']);
    expect(Number(out[2])).toBeGreaterThanOrEqual(8);
    expect(Number(out[2])).toBeLessThanOrEqual(10);
    expect(vm.finished).toBe(true);
    expect(st.t).toBeGreaterThanOrEqual(10000);
  });

  it('lists what the EV3 cannot run; a file name for the brick', () => {
    const ws = build([start({ type: 'nxt_mail_send', fields: { BOX: 1 }, inputs: { TEXT: t('hi') } }, set('s', t('text')))], [{ name: 's', id: 's' }]);
    expect(compileRbf(ws).unsupported.sort()).toEqual(['nxt_mail_send', 'textVariable']);
    expect(rbfName('Квадрат 2')).toBe('Kvadrat 2.rbf');
    expect(rbfName('!!!')).toBe('ZiBrick.rbf');
  });
});

describe('EV3 simulator runs uploaded programs', () => {
  it('upload, start: the simulated robot drives, the program ends by itself', async () => {
    const { Ev3 } = await import('../src/lib/ev3.js');
    const { Ev3SimTransport } = await import('../src/lib/ev3sim.js');
    const { SimTransport } = await import('../src/lib/simulator.js');
    clearField();
    const tr = new Ev3SimTransport();
    const ev3 = new Ev3(tr);
    await ev3.connect();
    const ws = build([start({ type: 'nxt_drive_for', fields: { DIR: '1' }, inputs: { SPEED: n(80) , SECS: n(0.3) } })]);
    const { bytes } = compileRbf(ws, { left: 1, right: 2 });
    await ev3.uploadFile('Go.rbf', bytes);
    const world = FIELD_ROBOTS.get(1);
    const x0 = world.robot.x;
    await ev3.startProgram('Go.rbf');
    await new Promise((r) => setTimeout(r, 150));
    expect(tr.sim.running).toMatch(/Go\.rbf$/);
    await new Promise((r) => setTimeout(r, 400));
    expect(world.robot.x).toBeGreaterThan(x0 + 5);
    expect(tr.sim.programError).toBe(null);
    expect(tr.sim.running).toBe(null);
    await ev3.disconnect();
    clearField();
  });
});

describe('beacon blocks on the EV3', () => {
  it('direction, distance, seen and a button, from one read of all channels', () => {
    const beacon = (what) => ({ block: { type: 'nxt_beacon', fields: { WHAT: what, CH: '2', PORT: '3' } } });
    const ws = build([
      start(
        pr(beacon('heading')),
        pr(beacon('distance')),
        pr({ block: { type: 'nxt_beacon_seen', fields: { CH: '1', PORT: '3' } } }),
        pr({ block: { type: 'nxt_ir_button', fields: { BUTTON: 'redUp', CH: '2', PORT: '3' } } }),
      ),
    ]);
    const { bytes, unsupported } = compileRbf(ws);
    expect(unsupported).toEqual([]);
    const { st, io } = fakeIo();
    io.readSiValues = (port, mode, n) => (mode === 1 ? [0, -128, -7, 33, 0, -128, 0, -128] : [0, 6, 0, 0]).slice(0, n);
    const vm = new RbfVm(bytes, io);
    while (st.t < 20000 && vm.run(20)) st.t += 1;
    expect(st.screen.filter((s) => s.text != null).map((s) => s.text)).toEqual(['-7', '33', '0', '1']);
  });
});
