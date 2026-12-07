import { describe, it, expect } from 'vitest';
import { ControlsRunner, control, output, newScheme, cleanScheme, shape, target, nextHubKey } from '../src/lib/controls.js';
import { VirtualHub } from '../src/lib/virtualhub.js';

const flush = () => new Promise((r) => setTimeout(r, 0));

function rig(scheme) {
  let t = 0;
  const now = () => t;
  const hubs = { main: new VirtualHub({ now }), h1: new VirtualHub({ now }) };
  const calls = [];
  for (const [k, h] of Object.entries(hubs)) {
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
    const c = control({ id: 'x', outputs: [output({ hub: 'main', port: 0 }), output({ hub: 'h1', port: 2, dir: -1, power: 50 })] });
    const { r, calls } = rig({ id: 's', name: '', hubs: [{ key: 'h1', model: 'technichub' }], controls: [c] });
    r.set('x', 1);
    r.tick();
    await flush();
    expect(calls).toEqual([['main', 0, 100], ['h1', 2, -50]]);
    r.tick();
    await flush();
    expect(calls.length).toBe(2);
  });

  it('the strongest of two controls on one motor wins', async () => {
    const a = control({ id: 'a', outputs: [output({ port: 1 })] });
    const b = control({ id: 'b', type: 'button', outputs: [output({ port: 1, power: 30 })] });
    const { r, calls } = rig({ id: 's', hubs: [], controls: [a, b] });
    r.set('a', 0.5);
    r.press('b');
    r.tick();
    await flush();
    expect(calls.at(-1)).toEqual(['main', 1, 50]);
  });

  it('toggle and button', async () => {
    const tg = control({ id: 't', type: 'toggle', outputs: [output({ port: 0, power: 60 })] });
    const bt = control({ id: 'b', type: 'button', outputs: [output({ port: 1 })] });
    const { r, calls } = rig({ id: 's', hubs: [], controls: [tg, bt] });
    r.press('t');
    r.press('b');
    r.tick();
    await flush();
    r.release('b');
    r.press('t');
    r.tick();
    await flush();
    expect(calls).toEqual([['main', 0, 60], ['main', 1, 100], ['main', 0, 0], ['main', 1, 0]]);
  });

  it('angle: goes to the position from its zero and holds it', async () => {
    const c = control({ id: 's', outputs: [output({ mode: 'angle', angle: 90, power: 50 })] });
    const { r, hubs, advance } = rig({ id: 'x', hubs: [], controls: [c] });
    await hubs.main.setMotor(0, 0);
    r.set('s', 1);
    r.tick();
    await flush();
    advance(1000);
    expect((await hubs.main.getOutputState(0)).rotationCount).toBe(90);
    r.set('s', -0.5);
    r.tick();
    await flush();
    advance(1000);
    expect((await hubs.main.getOutputState(0)).rotationCount).toBe(-45);
  });

  it('cycle (gearbox): each press the next position', async () => {
    const c = control({ id: 'g', type: 'cycle', positions: [0, 50, 100], outputs: [output({ mode: 'angle', angle: 180 })] });
    const { r, calls } = rig({ id: 'x', hubs: [], controls: [c] });
    r.press('g');
    r.tick();
    await flush();
    expect(calls.at(-1)).toEqual(['main', 0, 100, 90, { hold: true }]);
    r.press('g');
    r.press('g');
    expect(r.value('g')).toBe(0);
  });

  it('step: turns by its angle on every press', async () => {
    const c = control({ id: 'p', type: 'button', outputs: [output({ mode: 'step', angle: -45, power: 40 })] });
    const { r, calls } = rig({ id: 'x', hubs: [], controls: [c] });
    r.press('p');
    await flush();
    expect(calls).toEqual([['main', 0, -40, 45, { hold: true }]]);
  });

  it('ramp: power grows over the ramp time', async () => {
    const c = control({ id: 'x', outputs: [output({ ramp: 1 })] });
    const { r, calls, advance } = rig({ id: 's', hubs: [], controls: [c] });
    r.set('x', 1);
    r.tick();
    await flush();
    advance(150);
    r.tick();
    await flush();
    expect(calls.map((k) => k[2])).toEqual([5, 20]);
  });

  it('stop: everything off and nothing moves until touched again', async () => {
    const c = control({ id: 'x', spring: false, outputs: [output({ hub: 'h1' })] });
    const { r, hubs, calls } = rig({ id: 's', hubs: [{ key: 'h1', model: 'boost' }], controls: [c] });
    r.set('x', 1);
    r.tick();
    await flush();
    await r.stop();
    expect(hubs.h1.motors[0].power).toBe(0);
    r.set('x', 0);
    r.tick();
    expect(calls.length).toBe(1);
    r.set('x', 0.5);
    r.tick();
    await flush();
    expect(calls.at(-1)).toEqual(['h1', 0, 50]);
  });

  it('angle and step are skipped on a hub without rotation sensors', async () => {
    const c = control({ id: 'x', outputs: [output({ mode: 'angle' })] });
    const { r, calls } = rig({ id: 's', hubs: [], controls: [c] });
    r.canTacho = () => false;
    r.set('x', 1);
    r.tick();
    await flush();
    expect(calls).toEqual([]);
  });

  it('cleanScheme: fills defaults, drops outputs to unknown hubs and bad values', () => {
    const s = cleanScheme({
      name: 'x'.repeat(100),
      hubs: [{ key: 'h1', model: 'boost' }, { key: '__proto__', model: 'x' }],
      controls: [{ type: 'weird', outputs: [{ hub: 'h1', port: 1, power: 500, mode: 'fly' }, { hub: 'h9', port: 0 }, { hub: 'main', port: -1 }] }],
    });
    expect(s.name.length).toBe(60);
    expect(s.hubs).toEqual([{ key: 'h1', model: 'boost' }]);
    expect(s.controls[0].type).toBe('slider');
    expect(s.controls[0].outputs).toEqual([output({ hub: 'h1', port: 1, power: 100 })]);
    expect(() => cleanScheme({})).toThrow();
    expect(nextHubKey(s)).toBe('h2');
  });
});
