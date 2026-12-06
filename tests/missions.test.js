import { describe, it, expect } from 'vitest';
import { MISSIONS, checkMission, rating, missionById } from '../src/lib/missions.js';
import { SimBrick, WORLD, FIELD } from '../src/lib/simulator.js';

describe('missions', () => {
  it('stars, then won', () => {
    const m = missionById('two');
    const st = { got: new Set() };
    expect(checkMission(m, st, { x: 150, y: 50 }, true, 100)).toBe(null);
    expect(st.got.size).toBe(1);
    expect(checkMission(m, st, { x: 245, y: 152 }, true, 100)).toBe('won');
  });
  it('parking needs a stop inside the box', () => {
    const m = missionById('park');
    const st = { got: new Set() };
    const inBox = { x: m.park.x + 20, y: m.park.y + 15 };
    expect(checkMission(m, st, inBox, true, 100)).toBe(null);
    let r = null;
    for (let i = 0; i < 8; i++) r = checkMission(m, st, inBox, false, 100);
    expect(r).toBe('won');
  });
  it('rating by time', () => {
    const m = MISSIONS[0];
    expect(rating(m, m.par)).toBe(3);
    expect(rating(m, m.par * 1.5)).toBe(2);
    expect(rating(m, m.par * 5)).toBe(1);
  });
  it('every mission fits the field and its stars are reachable (not inside crates)', () => {
    for (const m of MISSIONS) {
      for (const s of [...m.stars, m.start]) {
        expect(s.x).toBeGreaterThan(8);
        expect(s.x).toBeLessThan(FIELD.w - 8);
        for (const o of m.obstacles ?? []) expect(s.x > o.x - 10 && s.x < o.x + o.w + 10 && s.y > o.y - 10 && s.y < o.y + o.h + 10).toBe(false);
      }
    }
  });
  it('the robot stops at a crate and the ultrasonic sensor sees it', () => {
    const b = new SimBrick();
    WORLD.obstacles = [{ x: 100, y: 80, w: 20, h: 40 }];
    Object.assign(b.robot, { x: 60, y: 100, heading: 0 });
    expect(b.wallDistance()).toBeLessThan(40);
    WORLD.obstacles = [];
    expect(b.wallDistance()).toBeGreaterThan(200);
  });
});
