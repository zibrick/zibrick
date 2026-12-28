// Several robots at once (up to MAX_ROBOTS). Robot 1 is the main one — the one every tab shows;
// robots 2–4 are added with "+" in the header. Each robot has its own connection, driving,
// sensors and kit (stores/robotSlot.js). This store keeps the list and routes driving input:
//
//   target 'all' — a convoy: the same stick drives every connected robot (each turns it into its
//                  own motors: a tank, a car with steering, a train)
//   target n     — only robot n
//   perPlayer    — each robot its own input: on-screen sticks side by side, gamepad i → robot i,
//                  keys WASD → the first robot, arrows → the second
import { defineStore } from 'pinia';
import { computed, watch } from 'vue';
import { persistedReactive } from '../composables/persisted.js';
import { BRICKS, brickHas } from '../lib/bricks/index.js';
import { MAX_ROBOTS, SLOTS } from './robotSlot.js';
import { useConnectionStore } from './connection.js';
import { useDriveStore } from './drive.js';
import { useKitStore } from './kit.js';
import { tr } from '../i18n/index.js';

/** Colors of the robots, the same everywhere (chips, sticks, remote): 1 is the accent. */
export const ROBOT_COLORS = { 1: 'var(--q-primary)', 2: '#29b6f6', 3: '#ff4fd8', 4: '#ffb300' };

export const useFleetStore = defineStore('fleet', () => {
  const settings = persistedReactive('fleet', { robots: [1], target: 1, perPlayer: false });
  const clean = () => {
    const list = [...new Set([1, ...(settings.robots ?? [])])].filter((s) => SLOTS.includes(s)).sort();
    if (list.join() !== (settings.robots ?? []).join()) settings.robots = list;
  };
  clean();

  const conn = (slot) => useConnectionStore(slot);
  const drive = (slot) => useDriveStore(slot);
  // every robot's stores exist from the start, so they hear its connection and run its driving
  watch(() => settings.robots, (list) => list.forEach((s) => {
    drive(s);
    useKitStore(s);
  }), { immediate: true });
  const robots = computed(() =>
    settings.robots.map((slot) => {
      const c = conn(slot);
      return { slot, color: ROBOT_COLORS[slot], model: c.brick, connected: c.connected, status: c.status, lost: !!c.lost, battery: c.connected ? c.battery : null, name: c.device?.name ?? tr(c.brick.title) };
    }),
  );
  /** Some robot is on the simulator's field: the field is worth showing. */
  const anySim = computed(() => settings.robots.some((s) => conn(s).isSim));
  const many = computed(() => settings.robots.length > 1);
  const connectedSlots = computed(() => robots.value.filter((r) => r.connected).map((r) => r.slot));
  const canAdd = computed(() => settings.robots.length < MAX_ROBOTS);
  /** Models a second robot can be: anything driven live (programs on the hub itself only as robot 1). */
  const extraModels = computed(() => Object.values(BRICKS).filter((b) => brickHas(b, 'motors')));

  /** Add a robot of this model; returns its slot (null when full). */
  function add(model) {
    const slot = SLOTS.find((s) => !settings.robots.includes(s));
    if (!slot || !BRICKS[model]) return null;
    conn(slot).settings.model = model;
    settings.robots = [...settings.robots, slot].sort();
    return slot;
  }
  async function remove(slot) {
    if (slot === 1) return;
    await conn(slot).disconnect().catch(() => {});
    settings.robots = settings.robots.filter((s) => s !== slot);
    if (settings.target === slot) settings.target = 1;
  }

  // ---- driving input
  /** Which robots the shared inputs drive now. */
  const targets = computed(() => {
    if (!many.value) return [1];
    if (settings.target === 'all') return connectedSlots.value;
    return settings.robots.includes(settings.target) ? [settings.target] : [1];
  });
  // a robot that stops being a target lets go of what it was given
  watch(targets, (now, old) => {
    for (const s of old ?? []) if (!now.includes(s)) drive(s).releaseAllInputs();
  }, { flush: 'sync' }); // at once: the next input must not reach a robot no longer driven
  // one robot left: back to the single-robot ways
  watch(many, (m) => {
    if (!m) {
      settings.target = 1;
      settings.perPlayer = false;
    }
  }, { flush: 'sync' });

  /** A shared input (the stick, keys, a gamepad, voice, a tilt controller): to the target robots. */
  function input(source, x, y, side = 0) {
    for (const s of targets.value) drive(s).setInput(source, x, y, side);
  }
  /** An input of one player: to robot `slot` only. */
  function inputTo(slot, source, x, y, side = 0) {
    if (settings.robots.includes(slot)) drive(slot).setInput(source, x, y, side);
  }
  /** Player i (0-based: a gamepad's index, a key set) → robot slot, in per-player mode. */
  const playerSlot = (i) => settings.robots[i] ?? null;
  /** Let go of an input on every robot (the tab lost focus, a source switched off). */
  function release(source) {
    for (const s of settings.robots) drive(s).setInput(source, 0, 0);
  }
  /** The "Action" of the target robots, or of one robot. */
  function action(long = false, slot = null) {
    for (const s of slot ? [slot] : targets.value) drive(s).action(long);
  }
  /** Run something on the target robots' clients (e.g. a horn). */
  function runOnTargets(fn, slot = null) {
    for (const s of slot ? [slot] : targets.value) conn(s).run(fn);
  }

  async function stopAll() {
    await Promise.all(settings.robots.map((s) => drive(s).stopAll()));
  }
  /** Lock the Drive inputs of every robot (the remote, the competition timer). Returns release(). */
  function lockAll(owner) {
    const releases = settings.robots.map((s) => drive(s).lock(owner));
    return () => releases.forEach((r) => r());
  }

  return {
    settings, robots, many, connectedSlots, canAdd, extraModels, targets, conn, drive,
    anySim, add, remove, input, inputTo, playerSlot, release, action, runOnTargets, stopAll, lockAll,
  };
});
