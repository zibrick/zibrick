import { describe, it, expect } from 'vitest';
import { migrateProfile, DATA_VERSION } from '../src/lib/migrations.js';

const profile = (data) => ({ data, get: (k) => data[k], set: (k, v) => (data[k] = v) });

describe('data migrations', () => {
  it('1 → 2: the extra hubs of every remote scheme become shared robots', () => {
    const p = profile({
      connection: { model: 'technichub' },
      controls: {
        current: 'a',
        deadzone: 0.1,
        schemes: [
          // "h1" means a BuWizz here and a BOOST in the other scheme
          { id: 'a', name: 'Crane', hubs: [{ key: 'h1', model: 'buwizz3' }], controls: [{ id: 'x', outputs: [{ hub: 'main', port: 0 }, { hub: 'h1', port: 1 }] }] },
          { id: 'b', name: 'Train', hubs: [{ key: 'h1', model: 'boost' }, { key: 'h2', model: 'buwizz3' }], controls: [{ id: 'y', outputs: [{ hub: 'h1', port: 0 }, { hub: 'h2', port: 3 }] }] },
          { name: 'broken' },
        ],
      },
    });
    expect(migrateProfile(p.get, p.set)).toBe(1);
    const d = p.data;
    expect(d.version).toBe(DATA_VERSION);
    expect(d.fleet.robots).toEqual([1, 2, 3]);
    expect(d['connection@2']).toEqual({ model: 'buwizz3' });
    expect(d['connection@3']).toEqual({ model: 'boost' });
    expect(d.controls.current).toBe('a');
    expect(d.controls.schemes.map((s) => s.id)).toEqual(['a', 'b']);
    expect(d.controls.schemes[0].controls[0].outputs.map((o) => [o.hub, o.port])).toEqual([[1, 0], [2, 1]]);
    expect(d.controls.schemes[1].controls[0].outputs.map((o) => [o.hub, o.port])).toEqual([[3, 0], [2, 3]]);
    expect(d.controls.schemes.every((s) => !('hubs' in s))).toBe(true);
  });

  it('runs once; new and empty profiles just get the version', () => {
    const p = profile({});
    migrateProfile(p.get, p.set);
    expect(p.data).toEqual({ version: DATA_VERSION });
    const again = profile({ version: DATA_VERSION, controls: { schemes: [{ id: 'z', hubs: [{ key: 'h1', model: 'boost' }], controls: [] }] } });
    expect(migrateProfile(again.get, again.set)).toBe(DATA_VERSION);
    expect(again.data.controls.schemes[0].hubs).toEqual([{ key: 'h1', model: 'boost' }]); // untouched
  });
});
