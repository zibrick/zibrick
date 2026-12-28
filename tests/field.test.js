import { describe, it, expect, afterEach } from 'vitest';
import { normField, onLineAt, colorAt, eraseAt, simplify, emptyField, LIMITS } from '../src/lib/fieldMap.js';
import { packJson, unpackJson } from '../src/lib/share.js';
import { fieldBrick, clearField, WORLD } from '../src/lib/simulator.js';

const sample = () => ({
  v: 1, oval: false,
  lines: [[20, 20, 120, 20]],
  walls: [{ x: 200, y: 0, w: 5, h: 100 }],
  crates: [{ x: 100, y: 150, w: 24, h: 24 }],
  spots: [{ x: 250, y: 150, r: 15, c: 3 }],
  start: { x: 40, y: 60, h: 90 },
});

describe('simulator field', () => {
  afterEach(() => {
    WORLD.field = null;
    WORLD.fieldOff = false;
  });

  it('cleans up a field from a file or link', () => {
    expect(normField(null)).toBeNull();
    expect(normField({ v: 2 })).toBeNull();
    const f = normField({ ...sample(), walls: [{ x: -5, y: 'a' }, { x: 10, y: 10, w: 999, h: 5 }], spots: [{ x: 1, y: 1, r: 5, c: 99 }], evil: '<script>' });
    expect(f.walls).toEqual([{ x: 10, y: 10, w: 290, h: 5 }]);
    expect(f.spots).toEqual([]);
    expect(f).not.toHaveProperty('evil');
    const many = normField({ v: 1, lines: Array.from({ length: 200 }, () => Array(400).fill(5)) });
    expect(many.lines.length).toBeLessThanOrEqual(LIMITS.lines);
    expect(many.lines.reduce((n, l) => n + l.length / 2, 0)).toBeLessThanOrEqual(LIMITS.points);
  });

  it('lines, spots, the standard oval', () => {
    const f = normField(sample());
    expect(onLineAt(f, 70, 21)).toBe(true);
    expect(onLineAt(f, 70, 30)).toBe(false);
    expect(onLineAt(null, 50, 100)).toBe(true); // the oval's left end
    expect(onLineAt(f, 50, 100)).toBe(false); // the user's field without the oval
    expect(colorAt(f, 250, 150)).toBe(3);
    expect(colorAt(f, 70, 20)).toBe(1);
    expect(colorAt(f, 150, 100)).toBe(6);
  });

  it('the eraser takes the nearest thing', () => {
    const f = normField(sample());
    expect(eraseAt(f, 250, 150)).toBe(true);
    expect(f.spots).toEqual([]);
    expect(eraseAt(f, 60, 22)).toBe(true);
    expect(f.lines).toEqual([]);
    expect(eraseAt(f, 150, 100)).toBe(false);
    expect(simplify([0, 0, 0.5, 0, 1, 0, 3, 0, 3.2, 0])).toEqual([0, 0, 3, 0, 3.2, 0]);
  });

  it('goes into a link and back', async () => {
    const f = normField(sample());
    expect(normField(await unpackJson(await packJson(f)))).toEqual(f);
  });

  it('the simulated robot starts there, sees the spot and bumps into the wall', () => {
    clearField();
    WORLD.field = normField(sample());
    const b = fieldBrick(1, 3);
    b.reset();
    expect(b.robot).toMatchObject({ x: 40, y: 60 });
    expect(b.robot.heading).toBeCloseTo(Math.PI / 2);
    Object.assign(b.robot, { x: 244, y: 150, heading: 0 });
    expect(b.colorUnder()).toBe(3);
    expect(b.reflected()).toBe(32);
    Object.assign(b.robot, { x: 150, y: 50, heading: 0 });
    expect(b.wallDistance()).toBeCloseTo(44, 0); // from the robot's front
    WORLD.fieldOff = true; // a mission: the standard field
    expect(b.wallDistance()).toBeGreaterThan(100);
  });
});
