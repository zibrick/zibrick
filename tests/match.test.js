// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { clock, useMatchStore } from '../src/stores/match.js';

describe('competition timer', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('clock text rounds up whole seconds', () => {
    expect(clock(150000)).toBe('2:30');
    expect(clock(9400)).toBe('0:10');
    expect(clock(0)).toBe('0:00');
  });

  it('countdown, round, pause, end; scores ranked by the best round', () => {
    vi.useFakeTimers();
    const m = useMatchStore();
    Object.assign(m.settings, { duration: 30, countdown: true, lockOutside: false, teams: [] });
    m.start();
    expect(m.phase).toBe('countdown');
    vi.advanceTimersByTime(3100);
    expect(m.phase).toBe('running');
    vi.advanceTimersByTime(10000);
    m.pause();
    const left = m.remaining;
    expect(left).toBeGreaterThan(19000);
    expect(left).toBeLessThanOrEqual(20000);
    vi.advanceTimersByTime(5000);
    expect(m.remaining).toBe(left);
    m.start();
    vi.advanceTimersByTime(left + 100);
    expect(m.phase).toBe('over');
    m.addTeam('Red');
    m.addTeam('Blue');
    m.addScore(0, 40);
    m.addScore(1, 55);
    m.addScore(0, 70);
    expect(m.ranking.map((r) => [r.name, r.best])).toEqual([['Red', 70], ['Blue', 55]]);
    vi.useRealTimers();
  });
});
