import { describe, it, expect } from 'vitest';
import { tiltToStick } from '../src/lib/tiltstick.js';
import { parseAccel } from '../src/lib/microbit.js';
import { LegoMario } from '../src/lib/mario.js';

describe('tilt controllers', () => {
  it('flat micro:bit: x and y are the level axes', () => {
    const ref = { x: 0, y: 0, z: -1 };
    expect(tiltToStick({ x: 0.5, y: 0, z: -0.87 }, ref)).toEqual({ x: 1, y: 0 });
    expect(tiltToStick({ x: 0, y: -0.25, z: -0.97 }, ref, { flipY: true })).toEqual({ x: 0, y: 0.5 });
  });
  it('upright figure: gravity on y, x and z become the stick', () => {
    const ref = { x: 0, y: 1, z: 0 };
    const s = tiltToStick({ x: 0, y: 0.9, z: 0.4 }, ref);
    expect(s.x).toBe(0);
    expect(s.y).toBeCloseTo(0.8);
    expect(tiltToStick({ x: 0, y: 0.9, z: 0.4 }, ref, { swap: true }).x).toBeCloseTo(0.8);
  });
  it('parses the micro:bit accelerometer', () => {
    const dv = new DataView(Int16Array.of(512, -1000, 0).buffer);
    expect(parseAccel(dv)).toEqual({ x: 0.512, y: -1, z: 0 });
  });
  it('Mario: colors from the scanner, barcodes ignored', () => {
    const m = new LegoMario({});
    m.devices.set(1, { raw: Uint8Array.of(0xff, 0xff, 0x15, 0x00) });
    expect(m.color).toBe('red');
    m.devices.set(1, { raw: Uint8Array.of(0x02, 0x00, 0xff, 0xff) });
    expect(m.color).toBe(null);
    m.devices.set(0, { raw: Uint8Array.of(0, 32, 0xe0) });
    expect(m.accel).toEqual({ x: 0, y: 1, z: -1 });
  });
});
