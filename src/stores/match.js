// Competition mode: a round timer for events (robot games, a class challenge) and a score table.
// The timer is wall-clock based (endAt), so a hidden tab or a slow phone doesn't make it drift.
// At the end of a round the robot stops; with `lockOutside` it also can't move before the start
// or after the end (no false starts), through the same lock programs use (drive.lock, on every robot).
import { defineStore } from 'pinia';
import { ref, computed, watch } from 'vue';
import { persistedReactive } from '@/composables/persisted.js';
import { playBrowserTone } from '@/lib/webaudio.js';
import { useFleetStore } from './fleet.js';
import { useProgramStore } from './program.js';
import { useControlsStore } from './controls.js';
import { t } from '@/i18n/index.js';
import { haptic } from '@/lib/haptics.js';

export const DURATIONS = [30, 60, 90, 120, 150, 180];
const COUNTDOWN = 3;

export const useMatchStore = defineStore('match', () => {
  const settings = persistedReactive('match', { duration: 150, countdown: true, lockOutside: false, teams: [] });
  // idle → countdown → running ⇄ paused → over
  const phase = ref('idle');
  const now = ref(Date.now());
  let endAt = 0; // running: when the round ends; countdown: when it starts
  let left = 0; // paused: ms left
  let timer = null;
  let lastBeep = null;
  let release = null;
  // the robot is held still (lockOutside, outside the round): drive, programs and My remote obey it
  const blocked = ref(false);

  const remaining = computed(() => {
    if (phase.value === 'idle') return settings.duration * 1000;
    if (phase.value === 'paused') return left;
    if (phase.value === 'over') return 0;
    return Math.max(0, endAt - now.value);
  });
  const active = computed(() => phase.value === 'countdown' || phase.value === 'running' || phase.value === 'paused');

  const beep = (hz, ms) => playBrowserTone(hz, ms);

  function loop() {
    now.value = Date.now();
    const ms = endAt - now.value;
    if (phase.value === 'countdown') {
      const n = Math.ceil(ms / 1000);
      if (n !== lastBeep && n > 0) (beep(660, 150), haptic('tick'));
      lastBeep = n;
      if (ms <= 0) begin(settings.duration * 1000);
    } else if (phase.value === 'running') {
      const n = Math.ceil(ms / 1000);
      if (n <= 5 && n > 0 && n !== lastBeep) (beep(990, 80), haptic('tick')); // the last seconds tick
      lastBeep = n;
      if (ms <= 0) end();
    }
  }
  function startTimer() {
    clearInterval(timer);
    timer = setInterval(loop, 50);
  }

  function lockRobot(on) {
    // every robot: several can play at once
    if (on && settings.lockOutside && !release) release = useFleetStore().lockAll(t('match.owner'));
    if (!on && release) {
      release();
      release = null;
    }
    blocked.value = !!release;
  }

  function begin(ms) {
    phase.value = 'running';
    endAt = Date.now() + ms;
    lastBeep = null;
    lockRobot(false);
    beep(880, 400);
    haptic('go');
    startTimer();
  }

  function start() {
    if (phase.value === 'paused') return begin(left);
    if (phase.value !== 'idle' && phase.value !== 'over') return;
    if (settings.countdown) {
      phase.value = 'countdown';
      endAt = Date.now() + COUNTDOWN * 1000;
      lastBeep = null;
      lockRobot(true);
      startTimer();
    } else begin(settings.duration * 1000);
  }

  function pause() {
    if (phase.value !== 'running') return;
    left = Math.max(0, endAt - Date.now());
    phase.value = 'paused';
    clearInterval(timer);
    stopRobot();
    lockRobot(true);
  }

  function end() {
    phase.value = 'over';
    clearInterval(timer);
    beep(220, 900);
    stopRobot();
    haptic('over'); // after Stop's own buzz
    lockRobot(true);
  }

  function reset() {
    clearInterval(timer);
    phase.value = 'idle';
    lockRobot(true);
  }

  function stopRobot() {
    useProgramStore().stop();
    useFleetStore().stopAll().catch(() => {});
    // My remote: its sliders would keep the motors (of every hub) going
    const controls = useControlsStore();
    if (controls.active) controls.stopAll().catch(() => {});
  }

  // the lock follows the setting: turning it off frees the robot at once
  watch(
    () => settings.lockOutside,
    (on) => {
      if (!on) lockRobot(false);
      else if (phase.value !== 'running') lockRobot(true);
    },
  );

  /** The window is closed. A round that has begun goes on (the chip in the header shows it);
   *  otherwise competition mode is over and the robot is free again. */
  function close() {
    if (phase.value === 'idle' || phase.value === 'over') {
      reset();
      lockRobot(false);
    }
  }

  // ---- score table
  function addTeam(name) {
    const n = String(name ?? '').trim().slice(0, 40);
    if (n) settings.teams.push({ name: n, scores: [] });
  }
  function removeTeam(i) {
    settings.teams.splice(i, 1);
  }
  function addScore(i, score) {
    const v = Number(score);
    if (Number.isFinite(v)) settings.teams[i]?.scores.push(v);
  }
  function removeScore(i, k) {
    settings.teams[i]?.scores.splice(k, 1);
  }
  /** Teams by their best round, best first. */
  const ranking = computed(() =>
    settings.teams
      .map((team, i) => ({ ...team, i, best: team.scores.length ? Math.max(...team.scores) : null }))
      .sort((a, b) => (b.best ?? -Infinity) - (a.best ?? -Infinity)),
  );

  return { settings, phase, remaining, active, blocked, ranking, start, pause, reset, close, addTeam, removeTeam, addScore, removeScore };
});

/** 150000 → "2:30", 9400 → "0:10" (whole seconds, rounded up: "0:00" only at the very end). */
export function clock(ms) {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
