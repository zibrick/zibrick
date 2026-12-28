// The running simulator mission (lib/missions.js): puts its crates and the robot on the field,
// watches the stars and the parking box, keeps the best result of each mission.
import { defineStore } from 'pinia';
import { ref, reactive, computed, watch } from 'vue';
import { FIELD_ROBOTS, WORLD } from '@/lib/simulator.js';
import { MISSIONS, missionById, checkMission, rating } from '@/lib/missions.js';
import { persistedReactive } from '@/composables/persisted.js';
import { useConnectionStore } from './connection.js';
import { useDriveStore } from './drive.js';
import { haptic } from '@/lib/haptics.js';

export const useMissionsStore = defineStore('missions', () => {
  const conn = useConnectionStore();
  const drive = useDriveStore();
  const best = persistedReactive('missions', { stars: {} }); // { id: 1..3 }
  const currentId = ref(null);
  const status = ref('idle'); // 'play' | 'won'
  const result = ref(0); // stars of the last win
  const state = reactive({ got: new Set(), stillMs: 0, started: 0, elapsed: 0 });
  let timer = null;
  let lastPos = null;

  const current = computed(() => (currentId.value ? missionById(currentId.value) : null));
  const total = computed(() => Object.values(best.stars).reduce((a, b) => a + b, 0));

  function place() {
    const b = FIELD_ROBOTS.get(1); // missions are for robot 1
    const m = current.value;
    if (!b || !m) return;
    Object.assign(b.robot, { ...m.start, trail: [] });
    b.onchange?.();
  }

  function start(id) {
    stop();
    currentId.value = id;
    const m = current.value;
    WORLD.obstacles = (m.obstacles ?? []).map((o) => ({ ...o }));
    WORLD.fieldOff = true; // a mission plays on the standard field
    drive.stopAll();
    place();
    Object.assign(state, { got: new Set(), stillMs: 0, started: Date.now(), elapsed: 0 });
    status.value = 'play';
    lastPos = null;
    timer = setInterval(tick, 100);
  }

  function tick() {
    const b = FIELD_ROBOTS.get(1); // missions are for robot 1
    const m = current.value;
    if (!b || !m || status.value !== 'play') return;
    state.elapsed = (Date.now() - state.started) / 1000;
    const pos = { x: b.robot.x, y: b.robot.y };
    const moving = !lastPos || Math.hypot(pos.x - lastPos.x, pos.y - lastPos.y) > 0.2;
    lastPos = pos;
    if (checkMission(m, state, pos, moving, 100) === 'won') {
      status.value = 'won';
      clearInterval(timer);
      drive.stopAll();
      result.value = rating(m, state.elapsed);
      best.stars[m.id] = Math.max(best.stars[m.id] ?? 0, result.value);
      haptic('success');
    }
  }

  function restart() {
    if (currentId.value) start(currentId.value);
  }

  function next() {
    const i = MISSIONS.findIndex((m) => m.id === currentId.value);
    if (i >= 0 && i < MISSIONS.length - 1) start(MISSIONS[i + 1].id);
    else stop();
  }

  function stop() {
    clearInterval(timer);
    timer = null;
    currentId.value = null;
    status.value = 'idle';
    WORLD.obstacles = [];
    WORLD.fieldOff = false;
  }

  // missions live on the simulator only
  watch(() => conn.isSim && conn.connected, (sim) => !sim && stop());

  return { MISSIONS, best, total, currentId, current, status, result, state, start, restart, next, stop };
});
