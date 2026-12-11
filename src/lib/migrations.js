// Saved data from older versions, brought up to date step by step. Runs on the current profile
// at start (boot/storage.js) and on a profile file being opened, before any store reads it.
// `get(key)` / `set(key, value)` read and write one profile's values (lib/storage.js keys).
//
//   1 → 2 (1.9): several robots. The extra hubs each "My remote" scheme had of its own become
//                robots 2–4 of the profile (fleet), shared by all schemes and the Drive tab.
import { legacyHubs, planHubSlots, cleanScheme, MAX_ROBOTS } from './controls.js';

export const DATA_VERSION = 2;

const STEPS = {
  2(get, set) {
    const controls = get('controls');
    if (!controls?.schemes?.length) return;
    const fleet = get('fleet') ?? { robots: [1], target: 1, perPlayer: false };
    const robots = [{ slot: 1, model: get('connection')?.model ?? 'nxt' }];
    for (const slot of fleet.robots ?? []) if (slot !== 1) robots.push({ slot, model: get(`connection@${slot}`)?.model });
    const schemes = [];
    for (const s of controls.schemes) {
      try {
        const plan = planHubSlots(legacyHubs(s), robots, MAX_ROBOTS);
        for (const r of plan.added) {
          robots.push(r);
          set(`connection@${r.slot}`, { model: r.model });
        }
        schemes.push(cleanScheme(s, { slots: plan.slots }));
      } catch {
        // a broken scheme was dropped on load before too
      }
    }
    set('controls', { ...controls, schemes });
    set('fleet', { ...fleet, robots: robots.map((r) => r.slot).sort() });
  },
};

/** Bring one profile's data up to DATA_VERSION. Returns the version it was at. */
export function migrateProfile(get, set) {
  const from = get('version') ?? 1;
  for (let v = from + 1; v <= DATA_VERSION; v++) STEPS[v]?.(get, set);
  if (from < DATA_VERSION) set('version', DATA_VERSION);
  return from;
}
