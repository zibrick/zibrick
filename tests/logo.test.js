import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { logoMarkup, logoLayers, toFrame } from '../src/lib/logo.js';
import { syncText } from '../scripts/sync-logo.mjs';

describe('logo', () => {
  it('the splash in index.html is the current logo (node scripts/sync-logo.mjs)', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toContain('<!-- logo:splash -->');
    expect(syncText(html)).toBe(html);
  });

  it('a CSS variable as the background goes into style, where it works', () => {
    const m = logoMarkup({ bg: 'var(--header-bg)' });
    expect(m).not.toMatch(/fill="var\(/);
    expect(m).toContain('style="fill:var(--header-bg)"');
  });

  it('has the parts the animations move', () => {
    const m = logoMarkup();
    for (const c of ['zl-all', 'zl-brick', 'zl-beam', 'zl-shock', 'zl-up', 'zl-tip']) expect(m).toContain(`class="${c}"`);
  });

  it('rasterizer layers: the absorber frame maps its lower eye onto the beam\'s first hole', () => {
    const [, beam, shock] = logoLayers();
    const hole = beam.holes[0];
    const [u, w] = toFrame([hole.cx, hole.cy], shock.fill[0].frame);
    expect(Math.abs(u) + Math.abs(w)).toBeLessThan(0.02);
  });
});
