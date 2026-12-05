import { describe, it, expect } from 'vitest';
import { makeBackup, isBackup, mergeBackup, backupFileName } from '../src/lib/backup.js';

const a = { blocks: { blocks: [{ type: 'nxt_start' }] } };
const b = { blocks: { blocks: [{ type: 'nxt_stop' }] } };

describe('backup', () => {
  it('round-trips through JSON and is recognised', () => {
    const data = JSON.parse(JSON.stringify(makeBackup({ A: a, B: b }, new Date('2026-12-05T10:00:00Z'))));
    expect(isBackup(data)).toBe(true);
    expect(data.projects).toEqual({ A: a, B: b });
    expect(isBackup(a)).toBe(false); // a single program is plain Blockly JSON
    expect(backupFileName(new Date('2026-12-05T10:00:00Z'))).toBe('zibrick-backup-2026-12-05.zibrick');
  });

  it('merges without overwriting', () => {
    const projects = { A: a, B: a };
    const res = mergeBackup(projects, makeBackup({ A: a, B: b, C: b }));
    // A is identical to an existing program: skipped. B differs: renamed. C: same content as the renamed B → skipped.
    expect(res).toEqual({ added: ['B 2'], skipped: 2 });
    expect(projects).toEqual({ A: a, B: a, 'B 2': b });
  });

  it('restores into an empty browser', () => {
    const projects = {};
    expect(mergeBackup(projects, makeBackup({ A: a, B: b })).added).toEqual(['A', 'B']);
  });
});
