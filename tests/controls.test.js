import { describe, it, expect } from 'vitest';
import { ControlsRunner, control, output, newScheme, cleanScheme, shape, target, legacyHubs, planHubSlots, sliderValue, restPos, stickToPos } from '../src/lib/controls.js';
import { VirtualHub } from './helpers/virtualhub.js';

const flush = () => new Promise((r) => setTimeout(r, 0));

function rig(scheme) {
  let t = 0;
  const now = () => t;
  const hubs = { 1: new VirtualHub({ now }), 2: new VirtualHub({ now }) };
  const calls = [];
  for (const [k, h] of Object.entries(hubs).map(([k, h]) => [Number(k), h])) {
    const set = h.setMotor.bind(h);
    h.setMotor = (...a) => (calls.push([k, ...a]), set(...a));
  }
  const r = new ControlsRunner({ clientOf: (k) => hubs[k], now });
  r.setScheme(scheme);
  return { r, hubs, calls, advance: (ms) => (t += ms) };
}

describe('controls', () => {
  it('a new scheme has a slider per motor port', () => {
    const s = newScheme('Crane', ['A', 'B', 'C']);
    expect(s.controls.map((c) => [c.type, c.label, c.outputs[0].port])).toEqual([['slider', 'A', 0], ['slider', 'B', 1], ['slider', 'C', 2]]);
  });

  it('a program button keeps its program and drives no motors itself', () => {
    const k = cleanScheme({ controls: [{ type: 'program', program: 'Lift', outputs: [{ hub: 1, port: 0 }] }] }).controls[0];
    expect([k.type, k.program, k.outputs]).toEqual(['program', 'Lift', []]);
    expect(control({ type: 'slider' }).program).toBe('');
    // switched to 'program' in the editor with outputs left over: the runner ignores them
    const s = { controls: [{ ...control({ type: 'program', program: 'Lift' }), outputs: [output({ port: 0 })] }] };
    const { r, calls } = rig(s);
    r.press(s.controls[0].id);
    expect(r.tick()).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('slider range: value, rest point, motor share, parameter', () => {
    const def = control({ type: 'slider' });
    expect([def.min, def.max, restPos(def), sliderValue(def, 0.5)]).toEqual([-100, 100, 0, 50]);
    const fwd = control({ type: 'slider', min: 0, max: 100 });
    expect([restPos(fwd), sliderValue(fwd, -1), sliderValue(fwd, 0), sliderValue(fwd, 1)]).toEqual([-1, 0, 50, 100]);
    expect(target(fwd, output({ power: 80 }), 1)).toEqual({ power: 80 });
    expect(target(fwd, output({ power: 80 }), -1)).toEqual({ power: 0 });
    const deg = control({ type: 'slider', min: 0, max: 360 });
    expect(target(deg, output({ mode: 'angle', angle: 360 }), 0)).toEqual({ angle: 180 });
    const off = control({ type: 'slider', min: 10, max: 20 });
    expect([restPos(off), sliderValue(off, 0.34)]).toEqual([-1, 16.7]);
    expect(stickToPos(fwd, 0)).toBe(-1);
    expect(stickToPos(fwd, 1)).toBe(1);
    expect(control({ type: 'slider', min: 5, max: 5 })).toMatchObject({ min: -100, max: 100 });
    // a program reads a named control
    const s = { controls: [control({ type: 'slider', min: 0, max: 100, param: 'speed' }), control({ type: 'toggle', param: 'lights' })] };
    const { r } = rig(s);
    expect(r.paramValue('speed')).toBe(0);
    r.set(s.controls[0].id, 0);
    r.press(s.controls[1].id);
    expect([r.paramValue('speed'), r.paramValue('lights'), r.paramValue('nope')]).toEqual([50, 1, null]);
    r.stop();
    expect(r.paramValue('speed')).toBe(0);
  });

  it('shape: dead zone and soft curve', () => {
    expect(shape(0.05)).toBe(0);
    expect(shape(1)).toBe(1);
    expect(shape(-0.55, { deadzone: 0.1 })).toBeCloseTo(-0.5);
    expect(shape(0.55, { deadzone: 0.1, curve: 'soft' })).toBeCloseTo(0.25);
  });

  it('target: speed, angle, cycle percent', () => {
    const c = control({ type: 'slider' });
    expect(target(c, output({ power: 80, dir: -1 }), 0.5)).toEqual({ power: -40 });
    expect(target(c, output({ mode: 'angle', angle: 90 }), -1)).toEqual({ angle: -90 });
    expect(target(control({ type: 'cycle' }), output({ mode: 'angle', angle: 270 }), 50)).toEqual({ angle: 135 });
  });

  it('one slider drives motors on two hubs, sends only changes', async () => {
    const c = control({ id: 'x', outputs: [output({ hub: 1, port: 0 }), output({ hub: 2, port: 2, dir: -1, power: 50 })] });
    const { r, calls } = rig({ id: 's', name: '', controls: [c] });
    r.set('x', 1);
    r.tick();
    await flush();
    expect(calls).toEqual([[1, 0, 100], [2, 2, -50]]);
    r.tick();
    await flush();
    expect(calls.length).toBe(2);
  });

  it('the strongest of two controls on one motor wins', async () => {
    const a = control({ id: 'a', outputs: [output({ port: 1 })] });
    const b = control({ id: 'b', type: 'button', outputs: [output({ port: 1, power: 30 })] });
    const { r, calls } = rig({ id: 's', controls: [a, b] });
    r.set('a', 0.5);
    r.press('b');
    r.tick();
    await flush();
    expect(calls.at(-1)).toEqual([1, 1, 50]);
  });

  it('toggle and button', async () => {
    const tg = control({ id: 't', type: 'toggle', outputs: [output({ port: 0, power: 60 })] });
    const bt = control({ id: 'b', type: 'button', outputs: [output({ port: 1 })] });
    const { r, calls } = rig({ id: 's', controls: [tg, bt] });
    r.press('t');
    r.press('b');
    r.tick();
    await flush();
    r.release('b');
    r.press('t');
    r.tick();
    await flush();
    expect(calls).toEqual([[1, 0, 60], [1, 1, 100], [1, 0, 0], [1, 1, 0]]);
  });

  it('angle: goes to the position from its zero and holds it', async () => {
    const c = control({ id: 's', outputs: [output({ mode: 'angle', angle: 90, power: 50 })] });
    const { r, hubs, advance } = rig({ id: 'x', controls: [c] });
    await hubs[1].setMotor(0, 0);
    r.set('s', 1);
    r.tick();
    await flush();
    advance(1000);
    expect((await hubs[1].getOutputState(0)).rotationCount).toBe(90);
    r.set('s', -0.5);
    r.tick();
    await flush();
    advance(1000);
    expect((await hubs[1].getOutputState(0)).rotationCount).toBe(-45);
  });

  it('cycle (gearbox): each press the next position', async () => {
    const c = control({ id: 'g', type: 'cycle', positions: [0, 50, 100], outputs: [output({ mode: 'angle', angle: 180 })] });
    const { r, calls } = rig({ id: 'x', controls: [c] });
    r.press('g');
    r.tick();
    await flush();
    expect(calls.at(-1)).toEqual([1, 0, 100, 90, { hold: true }]);
    r.press('g');
    r.press('g');
    expect(r.value('g')).toBe(0);
  });

  it('step: turns by its angle on every press', async () => {
    const c = control({ id: 'p', type: 'button', outputs: [output({ mode: 'step', angle: -45, power: 40 })] });
    const { r, calls } = rig({ id: 'x', controls: [c] });
    r.press('p');
    await flush();
    expect(calls).toEqual([[1, 0, -40, 45, { hold: true }]]);
  });

  it('ramp: power grows over the ramp time', async () => {
    const c = control({ id: 'x', outputs: [output({ ramp: 1 })] });
    const { r, calls, advance } = rig({ id: 's', controls: [c] });
    r.set('x', 1);
    r.tick();
    await flush();
    advance(150);
    r.tick();
    await flush();
    expect(calls.map((k) => k[2])).toEqual([5, 20]);
  });

  it('ramp: a slow ramp (steps under 0.5) still moves, also backwards', async () => {
    const c = control({ id: 'x', outputs: [output({ ramp: 10 })] });
    const { r, calls, advance } = rig({ id: 's', controls: [c] });
    r.set('x', -1);
    for (let i = 0; i < 10; i++) {
      r.tick();
      await flush();
      advance(40);
    }
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.at(-1)[2]).toBeLessThan(0);
  });

  it('stop: everything off and nothing moves until touched again', async () => {
    const c = control({ id: 'x', spring: false, outputs: [output({ hub: 2 })] });
    const { r, hubs, calls } = rig({ id: 's', controls: [c] });
    r.set('x', 1);
    r.tick();
    await flush();
    await r.stop();
    expect(hubs[2].motors[0].power).toBe(0);
    r.set('x', 0);
    r.tick();
    expect(calls.length).toBe(1);
    r.set('x', 0.5);
    r.tick();
    await flush();
    expect(calls.at(-1)).toEqual([2, 0, 50]);
  });

  it('angle and step are skipped on a hub without rotation sensors', async () => {
    const c = control({ id: 'x', outputs: [output({ mode: 'angle' })] });
    const { r, calls } = rig({ id: 's', controls: [c] });
    r.canTacho = () => false;
    r.set('x', 1);
    r.tick();
    await flush();
    expect(calls).toEqual([]);
  });

  it('cleanScheme: fills defaults, turns old hub keys into robots, drops unknown hubs and bad values', () => {
    const old = {
      name: 'x'.repeat(100),
      hubs: [{ key: 'h1', model: 'boost' }, { key: '__proto__', model: 'x' }],
      controls: [{ type: 'weird', outputs: [{ hub: 'h1', port: 1, power: 500, mode: 'fly' }, { hub: 'h9', port: 0 }, { hub: 'main', port: -1 }, { hub: 'main', port: 2 }] }],
    };
    expect(legacyHubs(old)).toEqual([{ key: 'h1', model: 'boost' }]);
    const s = cleanScheme(old, { slots: { h1: 3 } });
    expect(s.name.length).toBe(60);
    expect('hubs' in s).toBe(false);
    expect(s.controls[0].type).toBe('slider');
    expect(s.controls[0].outputs).toEqual([output({ hub: 3, port: 1, power: 100 }), output({ hub: 1, port: 2 })]);
    expect(cleanScheme({ controls: [{ outputs: [{ hub: 5, port: 0 }, { hub: 4, port: 0 }] }] }).controls[0].outputs.map((o) => o.hub)).toEqual([4]);
    expect(() => cleanScheme({})).toThrow();
  });

  it('planHubSlots: same model reused, new robots while there is room', () => {
    const robots = [{ slot: 1, model: 'technichub' }, { slot: 2, model: 'buwizz3' }];
    // a second Technic Hub can't be robot 1 (that is 'main' in the same scheme): a new robot
    expect(planHubSlots([{ key: 'h1', model: 'buwizz3' }, { key: 'h2', model: 'technichub' }], robots)).toEqual({ slots: { h1: 2, h2: 3 }, added: [{ slot: 3, model: 'technichub' }] });
    // two hubs of one model in one scheme are two robots; past 4 robots a hub is left out
    expect(planHubSlots([{ key: 'h1', model: 'boost' }, { key: 'h2', model: 'boost' }, { key: 'h3', model: 'boost' }], robots).slots).toEqual({ h1: 3, h2: 4, h3: null });
  });
});

describe('tilt control', () => {
  it('shows a robot, drives nothing', async () => {
    const { control, cleanScheme, ControlsRunner } = await import('../src/lib/controls.js');
    const c = control({ type: 'tilt', robot: 3, outputs: [{ hub: 1, port: 0 }] });
    expect(c.type).toBe('tilt');
    expect(c.robot).toBe(3);
    expect(c.outputs).toEqual([]);
    expect(control({ type: 'tilt', robot: 9 }).robot).toBe(1);
    const s = cleanScheme({ controls: [c] });
    const sent = [];
    const r = new ControlsRunner({ clientOf: () => ({ setMotor: (...a) => sent.push(a) }) });
    r.setScheme(s);
    r.press(c.id);
    expect(r.tick()).toEqual([]);
  });
});
