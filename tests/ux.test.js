import { describe, it, expect } from 'vitest';
import { BRICKS } from '../src/lib/bricks/index.js';
import { kitCards, cardOf, KIT_CHOICES } from '../src/lib/kitChoices.js';
import { KIT_ART } from '../src/lib/kitArt.js';
import { NEWS, newsSince, latestNews, newer, minor } from '../src/lib/news.js';

describe('connect wizard cards', () => {
  it('every model is in exactly one card, every drawing exists', () => {
    const cards = kitCards(Object.values(BRICKS));
    const all = cards.flatMap((c) => c.models);
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual(Object.keys(BRICKS).sort());
    expect(cards.some((c) => c.id === 'other')).toBe(false); // a new model: add it to a card
    for (const c of KIT_CHOICES) if (c.art) expect(KIT_ART[c.art], c.art).toMatch(/^<svg/);
    expect(cardOf('pybricksTechnic').id).toBe('pup');
  });

  it('only the cards of the models given; an unknown model goes to "other"', () => {
    const cards = kitCards([BRICKS.nxt, { id: 'newThing' }]);
    expect(cards.map((c) => c.id)).toEqual(['nxt', 'other']);
  });
});

describe("what's new", () => {
  it('versions compare by minor', () => {
    expect(minor('2.10.3')).toBe('2.10');
    expect(newer('2.10', '2.9')).toBe(true);
    expect(newer('2.7', '2.7')).toBe(false);
  });

  it('lists what came after the version seen, up to the running one, only what the model can do', () => {
    const can = (need) => need !== 'screen';
    const items = newsSince('2.5', '2.7', can);
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => ['2.6', '2.7'].includes(i.v))).toBe(true);
    expect(items.some((i) => i.id === 'screen')).toBe(false);
    expect(newsSince('2.7', '2.7')).toEqual([]);
    expect(latestNews('2.7').length).toBe(NEWS.find((n) => n.v === '2.7').items.length);
  });
});
