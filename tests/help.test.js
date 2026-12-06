import { describe, it, expect } from 'vitest';
import { BRICKS } from '../src/lib/bricks/index.js';
import { helpFor } from '../src/lib/help.js';
import en from '../src/i18n/en/index.js';
import ru from '../src/i18n/ru/index.js';
import lt from '../src/i18n/lt/index.js';

const keysOf = (g) => [g.platforms, g.footer, ...g.sections.flatMap((s) => [s.title, ...(s.steps ?? []), s.note, s.after])].filter((k) => k?.startsWith('help.'));

describe('connection help', () => {
  it('every model gets its own steps, all translated', () => {
    for (const b of Object.values(BRICKS)) {
      const g = helpFor(b);
      expect(g.sections.length, b.id).toBeGreaterThan(0);
      for (const k of keysOf(g)) for (const L of [en, ru, lt]) expect(L.help[k.slice(5)], `${b.id} ${k}`).toBeTruthy();
    }
  });

  it('shows NXT steps only for the NXT', () => {
    expect(keysOf(helpFor(BRICKS.nxt))).toContain('help.bt1');
    for (const id of ['ev3', 'technichub', 'wedo1', 'robotisDream']) expect(keysOf(helpFor(BRICKS[id])), id).not.toContain('help.bt1');
    expect(helpFor(BRICKS.wedo1).platforms).toBe('help.platformsHid');
    expect(helpFor(BRICKS.spike).platforms).toBe('help.platformsBle');
  });
});
