import { describe, it, expect } from 'vitest';
import * as Blockly from 'blockly/core';
import { mecanumMix } from '../src/lib/drive.js';
import { applyBlocklyLocale } from '../src/features/blocks/blocks.js';
import { compileRbf } from '../src/features/blocks/ev3code.js';
import { RbfVm } from '../src/lib/rbf.js';
import { fieldBrick, clearField } from '../src/lib/simulator.js';
import { makeTile, tilesProject, projectToTiles } from '../src/features/blocks/tiles.js';
import { ROBOTS } from '../src/lib/robots.js';

describe('mecanum mixing', () => {
  it('forward, sideways, turning, diagonal', () => {
    expect(mecanumMix(0, 1, 0)).toEqual({ fl: 100, fr: 100, rl: 100, rr: 100 });
    expect(mecanumMix(0, 0, 1)).toEqual({ fl: 100, fr: -100, rl: -100, rr: 100 });
    expect(mecanumMix(0, 0, -1)).toEqual({ fl: -100, fr: 100, rl: 100, rr: -100 });
    expect(mecanumMix(1, 0, 0)).toEqual({ fl: 100, fr: -100, rl: 100, rr: -100 });
    const d = mecanumMix(0, 0.7, 0.7);
    expect(d.fr).toBe(0);
    expect(d.rl).toBe(0);
    expect(d.fl).toBeGreaterThan(90);
    expect(mecanumMix(0, 0.1, 0.05)).toEqual({ fl: 0, fr: 0, rl: 0, rr: 0 });
  });
});

describe('mecanum in the simulator', () => {
  it('drives sideways without turning', async () => {
    clearField();
    const b = fieldBrick(1, 4);
    b.drive = { left: 0, right: 1, leftRear: 2, rightRear: 3, dirLeft: 1, dirRight: 1, wheel: 6, axle: 15 };
    const start = { ...b.robot };
    const p = [60, -60, -60, 60];
    b.motors.forEach((m, i) => Object.assign(m, { power: p[i], mode: 1, run: 0x20 }));
    for (let i = 0; i < 20; i++) {
      b._last = performance.now() - 50;
      b.step();
    }
    expect(Math.abs(b.robot.heading)).toBeLessThan(0.01);
    expect(Math.abs(b.robot.x - start.x)).toBeLessThan(0.5);
    expect(b.robot.y - start.y).toBeGreaterThan(5); // to the right of "facing +x" = down on screen
  });
});

describe('mecanum blocks', () => {
  it('a tile goes sideways and back', () => {
    const tile = { ...makeTile('slide'), side: -1, secs: 2 };
    const json = tilesProject({ rows: [[tile]] });
    expect(projectToTiles({ blocks: json.blocks }).rows[0][0]).toMatchObject({ type: 'slide', side: -1, secs: 2 });
  });

  it('an EV3 program turns all four wheels', async () => {
    await applyBlocklyLocale('en');
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load({ blocks: { blocks: [{ type: 'nxt_start', inputs: { DO: { block: {
      type: 'nxt_strafe', fields: { DIR: '1' }, inputs: { ROT: { shadow: { type: 'math_number', fields: { NUM: 1 } } }, SPEED: { shadow: { type: 'math_number', fields: { NUM: 50 } } } },
      next: { block: { type: 'nxt_drive_rot', fields: { DIR: '1' }, inputs: { ROT: { shadow: { type: 'math_number', fields: { NUM: 1 } } }, SPEED: { shadow: { type: 'math_number', fields: { NUM: 40 } } } } } },
    } } } }] } }, ws);
    const r = ROBOTS.ev3Mecanum;
    const { bytes, unsupported } = compileRbf(ws, { left: r.left, right: r.right, leftRear: r.leftRear, rightRear: r.rightRear, dirLeft: 1, dirRight: 1, wheel: 6, axle: 15 });
    expect(unsupported).toEqual([]);
    const calls = [];
    const io = new Proxy({}, {
      get: (_, k) => (k === 'battery' ? () => 7.9 : k === 'outputBusy' || k === 'soundBusy' ? () => false : k === 'readSi' ? () => 0 : (...a) => calls.push([k, ...a])),
    });
    const vm = new RbfVm(bytes, io);
    for (let i = 0; i < 200 && vm.run(50); i++);
    const steps = calls.filter((c) => /step/i.test(c[0]));
    expect(steps.length).toBe(8);
    expect(steps.slice(0, 4).map((c) => [c[1], c[2]])).toEqual([[0, 50], [1, -50], [2, -50], [3, 50]]);
    ws.dispose();
  });
});
