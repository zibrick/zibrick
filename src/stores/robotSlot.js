// Up to MAX_ROBOTS robots at once (stores/fleet.js). Everything that belongs to one robot — its
// connection, driving, sensors, kit — is a store per robot "slot" 1..MAX_ROBOTS: the same code,
// its own state and its own saved settings. Slot 1 is the main robot and keeps the keys saved
// before there were several ('drive'); the others save under 'drive@2', 'drive@3'…
import { defineStore } from 'pinia';

export const MAX_ROBOTS = 4;
export const SLOTS = Array.from({ length: MAX_ROBOTS }, (_, i) => i + 1);

/** The saved key of `key` for robot `slot`. */
export const slotKey = (key, slot = 1) => (slot === 1 ? key : `${key}@${slot}`);

/**
 * A store with one instance per robot: `setup(slot)` returns the Pinia setup function.
 * The result is `useX(slot = 1)`.
 */
export function slotStore(name, setup) {
  const defs = new Map();
  return (slot = 1) => {
    if (!Number.isInteger(slot) || slot < 1 || slot > MAX_ROBOTS) slot = 1;
    if (!defs.has(slot)) defs.set(slot, defineStore(slotKey(name, slot), setup(slot)));
    return defs.get(slot)();
  };
}
