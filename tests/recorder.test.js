import { describe, it, expect } from 'vitest';
import { recordingToTiles, classify } from '../src/lib/recorder.js';

// samples every 100 ms: [ms, left, right]
const rec = (...parts) => {
  const out = [];
  let t = 0;
  for (const [ms, left, right] of parts) for (let i = 0; i < ms / 100; i++, t += 100) out.push({ t, left, right });
  return out;
};

describe('repeat after me', () => {
  it('classifies moves', () => {
    expect(classify({ left: 60, right: 60 })).toBe('forward');
    expect(classify({ left: -50, right: -45 })).toBe('back');
    expect(classify({ left: 50, right: -50 })).toBe('right');
    expect(classify({ left: 0, right: 40 })).toBe('left');
    expect(classify({ left: 3, right: 5 })).toBe('idle');
    expect(classify({ left: 60, right: -80 }, true)).toBe('left'); // car: speed, steering
  });
  it('forward, turn, forward → tiles', () => {
    const robot = { wheel: 5.6, axle: 11.5 };
    // 2 wheel turns forward at full power, a quarter turn right (spin at 40 %: ~175°/s), then 1 turn at half power
    const tiles = recordingToTiles(rec([800, 100, 100], [300, 0, 0], [500, 40, -40], [300, 0, 0], [800, 50, 50]), { robot });
    expect(tiles.map((t) => t.type)).toEqual(['forward', 'right', 'forward']);
    expect(tiles[0]).toMatchObject({ secs: 2, speed: 3 });
    expect(tiles[1].n).toBe(1);
    expect(tiles[2]).toMatchObject({ secs: 1, speed: 2 });
  });
  it('ignores jitter and long drives split into 5-turn tiles', () => {
    expect(recordingToTiles(rec([100, 80, 80]))).toEqual([]);
    const long = recordingToTiles(rec([2800, 100, 100]), { robot: { wheel: 5.6 } });
    expect(long.map((t) => t.secs)).toEqual([5, 2]);
  });
  it('records the action button', () => {
    const tiles = recordingToTiles([...rec([800, 100, 100]), { t: 900, event: 'action' }]);
    expect(tiles.map((t) => t.type)).toEqual(['forward', 'action']);
  });
});
