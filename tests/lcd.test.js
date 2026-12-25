import { describe, it, expect } from 'vitest';
import { Lcd, PICTURE_IDS, pictureShapes } from '../src/lib/lcd.js';
import { Nxt, BUTTON } from '../src/lib/nxt.js';
import { SimTransport, clearField } from '../src/lib/simulator.js';

describe('lcd', () => {
  it('pages round trip', () => {
    const a = new Lcd();
    a.line(0, 0, 99, 63);
    a.text(10, 20, 'Hi 42');
    a.circle(50, 32, 20);
    const b = Lcd.fromPages(a.toPages());
    expect([...b.px]).toEqual([...a.px]);
    expect(a.get(0, 0)).toBe(1);
    expect(a.get(99, 63)).toBe(1);
  });
  it('pictures fit the screen', () => {
    for (const id of PICTURE_IDS) {
      const shapes = pictureShapes(id, 100, 64);
      expect(shapes.length).toBeGreaterThan(0);
      for (const s of shapes)
        if (s.kind === 'line') for (const v of [s.x1, s.x2]) expect(v >= 0 && v < 100).toBe(true);
    }
  });
});

describe('NXT screen over IO maps', () => {
  it('reads the menu, presses buttons, writes the screen', async () => {
    clearField();
    const t = new SimTransport();
    const nxt = new Nxt(t);
    await t.open();
    await nxt.connect();
    const before = await nxt.getScreen();
    expect(before.length).toBe(800);
    expect(before.some((b) => b)).toBe(true);
    await nxt.pressButton('right');
    const after = await nxt.getScreen();
    expect([...after]).not.toEqual([...before]);
    const lcd = new Lcd();
    lcd.picture('heart');
    await nxt.setScreen(lcd.toPages());
    expect([...(await nxt.getScreen())]).toEqual([...lcd.toPages()]);
    await nxt.writeIoMap(0x000c0001, 28, [BUTTON.exit]);
    expect([...(await nxt.getScreen())]).not.toEqual([...lcd.toPages()]);
    await nxt.disconnect();
  });
});

import * as Blockly from 'blockly/core';
import { applyBlocklyLocale } from '../src/features/blocks/blocks.js';
import { compileRxe } from '../src/features/blocks/nxtcode.js';
import { compileRbf } from '../src/features/blocks/ev3code.js';
import { RbfVm } from '../src/lib/rbf.js';
import { compilePython } from '../src/features/blocks/python.js';
import { matrixBits } from '../src/lib/lcd.js';

const n = (v) => ({ shadow: { type: 'math_number', fields: { NUM: v } } });
const build = (blocks) => {
  const ws = new Blockly.Workspace();
  Blockly.serialization.workspaces.load({ blocks: { blocks } }, ws);
  return ws;
};
const chain = (...list) => {
  for (let i = list.length - 2; i >= 0; i--) list[i] = { ...list[i], next: { block: list[i + 1] } };
  return list[0];
};
const start = (...list) => ({ type: 'nxt_start', inputs: { DO: { block: chain(...list) } } });
const drawing = () => start(
  { type: 'nxt_screen_picture', fields: { PIC: 'heart' } },
  { type: 'nxt_screen_line', inputs: { X1: n(0), Y1: n(0), X2: n(99), Y2: n(63) } },
  { type: 'nxt_screen_circle', inputs: { X: n(80), Y: n(20), R: n(5) } },
  { type: 'nxt_screen_dot', inputs: { X: n(3), Y: n(60) } },
  { type: 'nxt_wait', inputs: { SECS: n(5) } },
);

describe('pictures in programs on the brick', () => {
  it('NXT: the simulated brick draws what the blocks say', async () => {
    await applyBlocklyLocale('en');
    const { bytes, unsupported } = compileRxe(build([drawing()]));
    expect(unsupported).toEqual([]);
    clearField();
    const t = new SimTransport();
    const nxt = new Nxt(t);
    await t.open();
    await nxt.connect();
    await nxt.uploadFile('Pic.rxe', bytes);
    await nxt.startProgram('Pic.rxe');
    await new Promise((r) => setTimeout(r, 150));
    const want = new Lcd();
    want.picture('heart');
    want.line(0, 0, 99, 63);
    want.circle(80, 20, 5);
    want.dot(3, 60);
    expect([...(await nxt.getScreen())]).toEqual([...want.toPages()]);
    await nxt.disconnect();
  });

  it('EV3: lines and circles, scaled to 178 × 128', async () => {
    const { bytes, unsupported } = compileRbf(build([drawing()]));
    expect(unsupported).toEqual([]);
    const calls = [];
    const io = new Proxy({}, {
      get: (_, k) => (k === 'battery' ? () => 7.9 : k === 'outputBusy' || k === 'soundBusy' ? () => false : k === 'readSi' ? () => 0 : (...a) => calls.push([k, ...a])),
    });
    const vm = new RbfVm(bytes, io);
    for (let i = 0; i < 100 && vm.run(50); i++);
    expect(calls.filter((c) => c[0] === 'line').length).toBeGreaterThan(10);
    expect(calls).toContainEqual(['line', 0, 7, 176, 119]);
    expect(calls).toContainEqual(['circle', 142, 43, 9]);
    expect(calls).toContainEqual(['pixel', 5, 114]);
  });

  it('SPIKE: the light matrix in the hub program', async () => {
    const ws = build([start({ type: 'nxt_matrix_image', fields: { PIC: 'heart' } })]);
    const { code } = compilePython(ws, {});
    const bits = matrixBits('heart');
    expect(code).toContain(`light_matrix.show([${Array.from({ length: 25 }, (_, i) => ((bits >> i) & 1 ? 100 : 0)).join(', ')}])`);
  });
});

import { vllWord, vllPulses, MicroScout, VllSimTransport, VLL } from '../src/lib/vll.js';
describe('VLL (Micro Scout)', () => {
  it('checksum and bits, MSB first', () => {
    expect(vllWord(0) >> 7).toBe(7);
    expect(vllWord(10) & 0x7f).toBe(10);
    const p = vllPulses(0);
    expect(p[0]).toEqual([false, 20]);
    expect(p.length).toBe(1 + 20 + 3);
    expect(p.slice(1, 3)).toEqual([[true, 20], [false, 40]]); // checksum 7: the first bit is 1
    expect(p.at(-1)).toEqual([true, 120]);
  });
  it('drives: only changes are sent', async () => {
    clearField();
    const s = new MicroScout(new VllSimTransport());
    await s.connect();
    await s.setMotor(0, 80);
    await s.setMotor(0, 60);
    await s.setMotor(0, -50);
    await s.setMotor(0, 0);
    await s.playSound(2);
    expect(s.t.codes).toEqual([VLL.FORWARD, VLL.REVERSE, VLL.STOP, VLL.BEEP + 1]);
    await s.disconnect();
  });
});

import { Ev3, ev3Screen } from '../src/lib/ev3.js';
import { Ev3SimTransport } from '../src/lib/ev3sim.js';
describe('EV3 screen', () => {
  it('reads the framebuffer, buttons change the menu', async () => {
    clearField();
    const ev3 = new Ev3(new Ev3SimTransport());
    await ev3.connect();
    const a = await ev3.getScreen();
    expect(a.w).toBe(178);
    expect(ev3.screenInfo).toEqual({ way: 'direct', bytes: 7680 });
    expect(a.px.some((v) => v)).toBe(true);
    await ev3.pressButton('right');
    await new Promise((r) => setTimeout(r, 50));
    const b = await ev3.getScreen();
    expect([...b.px]).not.toEqual([...a.px]);
    await ev3.disconnect();
  });
  it('1 bit a dot, 24 bytes a row', () => {
    const d = new Uint8Array(3072);
    d[24 * 5] = 0b10; // row 5, x 1
    const lcd = ev3Screen(d);
    expect(lcd.get(1, 5)).toBe(1);
    expect(lcd.px.reduce((a, v) => a + v, 0)).toBe(1);
  });
});
