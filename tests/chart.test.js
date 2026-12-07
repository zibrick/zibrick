import { describe, it, expect } from 'vitest';
import { seriesPath, timeTicks, timelineCsv } from '../src/lib/chart.js';

describe('chart', () => {
  it('draws a series in its own range and breaks on gaps', () => {
    const pts = [{ t: 0, v: 0 }, { t: 500, v: 10 }, { t: 600, v: null }, { t: 1000, v: 5 }];
    const r = seriesPath(pts, 0, 1000, 100, 50);
    expect(r.lo).toBe(0);
    expect(r.hi).toBe(10);
    expect(r.d).toBe('M0.0 48.0L50.0 2.0M100.0 25.0');
  });

  it('a flat line sits in the middle; nothing to draw is empty', () => {
    expect(seriesPath([{ t: 0, v: 3 }, { t: 10, v: 3 }], 0, 10, 10, 10).d).toBe('M0.0 5.0L10.0 5.0');
    expect(seriesPath([{ t: 0, v: null }], 0, 10, 10, 10).d).toBe('');
  });

  it('ticks and CSV', () => {
    expect(timeTicks(30)).toEqual([-0, -10, -20, -30]);
    expect(timeTicks(10)).toEqual([-0, -5, -10]);
    expect(timelineCsv([{ t: 1000, v: [1, null] }, { t: 1500, v: [2, 7] }], ['a', 'b'])).toBe('time_s,a,b\n0.00,1,\n0.50,2,7');
  });
});
