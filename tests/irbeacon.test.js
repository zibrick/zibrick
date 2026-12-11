import { describe, it, expect } from 'vitest';
import { FIELD_ROBOTS, clearField } from '../src/lib/simulator.js';
import { irButtonsOf, irCodesWith, irCodeOf, parseSeek, irToTracks } from '../src/lib/irbeacon.js';

describe('EV3 IR beacon', () => {
  it('button codes both ways', () => {
    expect(irButtonsOf(6)).toEqual(['redUp', 'blueDown']);
    expect(irCodesWith('redUp')).toEqual([1, 5, 6, 10]);
    expect(irCodeOf(['blueDown', 'redUp'])).toBe(6);
    expect(irCodeOf(['beacon'])).toBe(9);
    expect(irCodeOf([])).toBe(0);
  });

  it('seek values per channel; −128 = not seen', () => {
    const c = parseSeek([0, -128, -12, 40, 0, -128, 0, -128]);
    expect(c[0]).toEqual({ heading: 0, distance: 100, seen: false });
    expect(c[1]).toEqual({ heading: -12, distance: 40, seen: true });
  });

  it('remote buttons drive like the LEGO remote; the beacon button stops', () => {
    expect(irToTracks([5, 0, 0, 0])).toEqual({ left: 1, right: 1, stop: false });
    expect(irToTracks([0, 2, 3, 0])).toEqual({ left: -1, right: 1, stop: false });
    expect(irToTracks([9]).stop).toBe(true);
  });
});

describe('EV3 simulator with an IR sensor', () => {
  it('reports the sensor chosen on the Sensors tab, the beacon in seek mode and its buttons', async () => {
    const { Ev3 } = await import('../src/lib/ev3.js');
    const { Ev3SimTransport } = await import('../src/lib/ev3sim.js');
    const { SimTransport, WORLD } = await import('../src/lib/simulator.js');
    clearField();
    const ev3 = new Ev3(new Ev3SimTransport({ sensors: ['touch', 'none', 'colorFull', 'irBeacon'] }));
    await ev3.connect();
    expect(await ev3.detectSensor(3)).toEqual(['infrared', 'irBeacon', 'irRemote']);
    expect(WORLD.beacon.on).toBe(true);
    const r = FIELD_ROBOTS.get(1).robot;
    Object.assign(r, { x: 100, y: 100, heading: 0 });
    Object.assign(WORLD.beacon, { x: 180, y: 100, channel: 2, buttons: ['blueUp'] });
    const seek = await ev3.readSiValues(3, 1, 8);
    expect(seek.slice(0, 2)).toEqual([0, -128]); // channel 1: nothing
    expect(seek.slice(2, 4)).toEqual([0, 40]); // straight ahead, 80 cm
    expect(await ev3.readSiValues(3, 2, 4)).toEqual([0, 3, 0, 0]);
    r.heading = Math.PI; // turned away
    expect((await ev3.readSiValues(3, 1, 8))[3]).toBe(-128);
    await ev3.disconnect();
    expect(WORLD.beacon.on).toBe(false);
    WORLD.beacon.buttons = [];
    clearField();
  });
});
