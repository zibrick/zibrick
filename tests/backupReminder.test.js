import { describe, it, expect } from 'vitest';
import { backupDue, projectsHash } from '../src/lib/backup.js';

const DAY = 24 * 3600 * 1000;
const P = { a: { blocks: { blocks: [] } } };

describe('backup reminder', () => {
  it('waits for programs and a few days', () => {
    expect(backupDue({}, { first: 0 }, 100 * DAY)).toBe(false);
    expect(backupDue(P, { first: 0 }, 2 * DAY)).toBe(false);
    expect(backupDue(P, { first: 0 }, 3 * DAY)).toBe(true);
  });
  it('after a backup: only when changed and two weeks passed', () => {
    const st = { first: 0, last: DAY, lastHash: projectsHash(P) };
    expect(backupDue(P, st, 30 * DAY)).toBe(false);
    const changed = { ...P, b: {} };
    expect(backupDue(changed, st, 10 * DAY)).toBe(false);
    expect(backupDue(changed, st, 15 * DAY)).toBe(true);
  });
  it('"Later" snoozes', () => {
    expect(backupDue(P, { first: 0, snooze: 20 * DAY }, 10 * DAY)).toBe(false);
  });
});
