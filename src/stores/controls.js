// "My remote" (lib/controls.js): schemes of on-screen controls for one's own build, and the extra
// hubs they drive next to the main brick. While the remote is on the screen it owns the motors:
// the Drive tab's inputs (joystick, keyboard, gamepad) of every robot are paused (fleet.lockAll).
import { defineStore } from 'pinia';
import { reactive, ref, computed, markRaw, watch } from 'vue';
import { ControlsRunner, newScheme, cleanScheme, legacyHubs, planHubSlots, control as makeControl, shape, restPos, stickToPos } from '../lib/controls.js';
import { useFleetStore } from './fleet.js';
import { persistedReactive } from '../composables/persisted.js';
import { useConnectionStore } from './connection.js';
import { useLogStore } from './log.js';
import { t, tr } from '../i18n/index.js';
import { useMatchStore } from './match.js';
import { useProgramStore } from './program.js';

const TICK_MS = 50;
const KEY_SLIDE = 0.08; // a slider driven by keys moves this much per tick

export const useControlsStore = defineStore('controls', () => {
  const conn = useConnectionStore();
  const log = useLogStore();
  const program = useProgramStore();

  const settings = persistedReactive('controls', { schemes: [], current: null, deadzone: 0.1, curve: 'linear' });
  settings.schemes = settings.schemes.flatMap((s) => {
    try {
      return [cleanScheme(s)];
    } catch {
      return [];
    }
  });
  const scheme = computed(() => settings.schemes.find((s) => s.id === settings.current) ?? settings.schemes[0] ?? null);

  // ---- the robots a scheme drives: robot 1 and the others of the fleet (stores/fleet.js)
  const fleet = useFleetStore();
  const modelOf = (slot) => fleet.conn(slot).brick;
  const clientOf = (slot) => fleet.conn(slot).nxt;
  const canTacho = (slot) => fleet.conn(slot).can('tacho');
  const portsOf = (slot) => modelOf(slot)?.motorPorts ?? [];
  const hubConnected = (slot) => fleet.conn(slot).connected;
  /** The robots a control can drive: every robot of the fleet. */
  const hubSlots = computed(() => fleet.settings.robots);
  // robots whose model has the hub's own tilt sensor (a "Tilt" control can show them)
  const tiltSlots = computed(() => hubSlots.value.filter((slot) => fleet.conn(slot).can('imu')));

  const runner = markRaw(
    new ControlsRunner({
      clientOf: (k) => (hubConnected(k) ? clientOf(k) : null),
      canTacho,
      onError: (e) => log.error(t('log.motorError', { msg: e.message })),
    }),
  );
  // shown values of the controls (the runner's are plain, not reactive)
  const values = reactive({});
  const syncValues = () => {
    for (const c of scheme.value?.controls ?? []) values[c.id] = runner.value(c.id);
  };
  watch(scheme, (s) => {
    runner.setScheme(s);
    syncValues();
  }, { immediate: true });
  // an edited scheme: the runner sees the new controls, and starts sending again
  watch(() => JSON.stringify(scheme.value), () => {
    runner.scheme = scheme.value;
    runner.sent.clear();
  });
  // a robot (re)connected or gone: the runner sends everything again
  const subscribed = new Set();
  watch(hubSlots, (list) => {
    for (const slot of list) {
      if (subscribed.has(slot)) continue;
      subscribed.add(slot);
      fleet.conn(slot).onConnected(() => runner.forgetHub(slot));
      fleet.conn(slot).onDisconnected(() => runner.forgetHub(slot));
    }
  }, { immediate: true });

  /** A short name for a robot: "2 · Technic Hub". */
  function hubLabel(slot) {
    const b = modelOf(slot);
    return `${slot} · ${b ? tr(b.title) : '?'}`;
  }

  // ---- schemes
  function create(name) {
    const s = newScheme(name || t('controls.newName', { n: settings.schemes.length + 1 }), conn.brick.motorPorts);
    settings.schemes.push(s);
    settings.current = s.id;
    return s;
  }
  function remove(id) {
    const i = settings.schemes.findIndex((s) => s.id === id);
    if (i >= 0) settings.schemes.splice(i, 1);
    if (settings.current === id) settings.current = settings.schemes[0]?.id ?? null;
  }
  function duplicate(id) {
    const s = settings.schemes.find((x) => x.id === id);
    if (!s) return;
    const copy = cleanScheme({ ...JSON.parse(JSON.stringify(s)), id: undefined, name: `${s.name} 2` });
    settings.schemes.push(copy);
    settings.current = copy.id;
  }
  /** Add a scheme from a file; returns it. Throws on a file that is not one. */
  function importScheme(data) {
    const raw = data?.zibrick === 'remote' ? data.scheme : data;
    // a file from before 1.9 names its own extra hubs: they become robots (the same model if
    // there is one, else a new robot while there is room)
    const plan = planHubSlots(legacyHubs(raw), fleet.robots.map((r) => ({ slot: r.slot, model: r.model.id })));
    const s = cleanScheme(raw, { slots: plan.slots });
    for (const r of plan.added) fleet.add(r.model);
    if (settings.schemes.some((x) => x.id === s.id)) s.id = cleanScheme({ ...s, id: undefined }).id;
    settings.schemes.push(s);
    settings.current = s.id;
    return s;
  }
  // version 2: outputs name robots (1–4), no hubs of their own
  const exportScheme = (s) => JSON.stringify({ zibrick: 'remote', version: 2, scheme: s }, null, 1);

  function addControl(type) {
    const s = scheme.value;
    const c = makeControl({ type, outputs: [], robot: type === 'tilt' ? tiltSlots.value[0] ?? 1 : 1 });
    s.controls.push(c);
    return c;
  }
  function removeControl(id) {
    const s = scheme.value;
    s.controls = s.controls.filter((c) => c.id !== id);
  }
  function moveControl(id, by) {
    const list = scheme.value.controls;
    const i = list.findIndex((c) => c.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
  }

  // ---- input from the screen
  function set(id, v) {
    runner.set(id, v);
    values[id] = v;
  }
  function press(id) {
    const c = scheme.value?.controls.find((k) => k.id === id);
    if (c?.type === 'program') return runProgram(c);
    runner.press(id);
    syncValues();
  }
  // a program button: runs its program, a second press stops it; while one program runs, the
  // other program buttons do nothing (one program at a time, as on the Programs tab)
  function runProgram(c) {
    if (!c.program) return;
    if (program.running) {
      if (program.runningName === c.program) program.stop();
      return;
    }
    program.runProject(c.program);
  }
  const programRunning = (c) => c.type === 'program' && program.running && program.runningName === c.program;
  // a program stops its motors at the end: the sliders send their values again
  watch(() => program.running, (on) => !on && runner.sent.clear());
  function release(id) {
    runner.release(id);
    syncValues();
  }
  async function stopAll() {
    keysDown.clear();
    if (program.runningName) program.stop();
    await runner.stop();
    syncValues();
  }

  // ---- keyboard and gamepad bindings
  const keysDown = new Set();
  const learning = ref(null); // { id, what: 'key' | 'plus' | 'minus' | 'pad' } while waiting for a key or a gamepad
  let padRest = null; // axes and buttons when learning started: what moves is what gets bound
  const prevPad = [];

  const isTyping = (e) => {
    const el = e.target;
    return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  };
  function onKeyDown(e) {
    if (isTyping(e)) return;
    if (learning.value && learning.value.what !== 'pad') {
      e.preventDefault();
      const c = scheme.value.controls.find((k) => k.id === learning.value.id);
      if (c && e.code !== 'Escape') c.keys[learning.value.what] = e.code;
      learning.value = null;
      return;
    }
    if (e.code === 'Escape') return stopAll();
    if (e.repeat || keysDown.has(e.code)) return;
    let used = false;
    for (const c of scheme.value?.controls ?? []) {
      if (c.type === 'slider' ? c.keys.plus === e.code || c.keys.minus === e.code : c.keys.key === e.code) {
        used = true;
        if (c.type !== 'slider') press(c.id);
      }
    }
    if (used) {
      e.preventDefault();
      keysDown.add(e.code);
    }
  }
  function onKeyUp(e) {
    if (!keysDown.delete(e.code)) return;
    for (const c of scheme.value?.controls ?? []) if (c.type === 'button' && c.keys.key === e.code) release(c.id);
  }
  function onHidden() {
    if (document.hidden) stopAll();
  }

  function pollPad() {
    const pads = [...(navigator.getGamepads?.() ?? [])].filter((p) => p?.connected);
    const gp = pads[0];
    if (!gp) return;
    const axes = [...gp.axes];
    const pressed = gp.buttons.map((b) => b.pressed);
    if (learning.value?.what === 'pad') {
      padRest ??= { axes, pressed };
      const c = scheme.value.controls.find((k) => k.id === learning.value.id);
      const b = pressed.findIndex((p, i) => p && !padRest.pressed[i]);
      const a = axes.findIndex((v, i) => Math.abs(v - (padRest.axes[i] ?? 0)) > 0.6);
      if (c && c.type === 'slider' && a >= 0) c.pad = { axis: a, invert: axes[a] > 0 };
      else if (c && c.type !== 'slider' && b >= 0) c.pad = { button: b };
      if ((c?.type === 'slider' && a >= 0) || (c?.type !== 'slider' && b >= 0)) {
        learning.value = null;
        padRest = null;
        pressed.forEach((p, i) => (prevPad[i] = p));
      }
      return;
    }
    for (const c of scheme.value?.controls ?? []) {
      if (!c.pad) continue;
      if (c.type === 'slider' && c.pad.axis != null) {
        // the way the stick was pushed when bound counts as +1 (pushing up is −1 on gamepads)
        const raw = (gp.axes[c.pad.axis] ?? 0) * (c.pad.invert ? 1 : -1);
        const v = shape(raw, { deadzone: settings.deadzone, curve: settings.curve });
        if (v || padHeld.has(c.id)) {
          set(c.id, Math.round(stickToPos(c, v) * 1000) / 1000);
          if (v) padHeld.add(c.id);
          else padHeld.delete(c.id);
        }
      } else if (c.pad.button != null) {
        const i = c.pad.button;
        if (pressed[i] && !prevPad[i]) press(c.id);
        if (!pressed[i] && prevPad[i]) release(c.id);
      }
    }
    pressed.forEach((p, i) => (prevPad[i] = p));
  }
  const padHeld = new Set();

  // sliders driven by keys move while the key is held, and spring back when let go
  function keySliders() {
    for (const c of scheme.value?.controls ?? []) {
      if (c.type !== 'slider' || (!c.keys.plus && !c.keys.minus)) continue;
      const dir = (keysDown.has(c.keys.plus) ? 1 : 0) - (keysDown.has(c.keys.minus) ? 1 : 0);
      const v = runner.value(c.id);
      const rest = restPos(c);
      if (dir) set(c.id, Math.max(-1, Math.min(1, Math.round((v + dir * KEY_SLIDE) * 100) / 100)));
      else if (c.spring && v !== rest && !padHeld.has(c.id) && !touched.has(c.id) && keyMoved.has(c.id)) set(c.id, Math.abs(v - rest) <= KEY_SLIDE * 2 ? rest : v - Math.sign(v - rest) * KEY_SLIDE * 2);
      if (dir) keyMoved.add(c.id);
      else if (v === rest) keyMoved.delete(c.id);
    }
  }
  const keyMoved = new Set();
  const touched = new Set(); // sliders held by a finger: keys and gamepads don't spring them back
  const touch = (id, on) => (on ? touched.add(id) : touched.delete(id));

  // ---- running while the remote is on the screen
  const active = ref(false);
  let timer = null;
  let releaseDrive = null;
  let wasBlocked = false;
  const match = useMatchStore();
  function start() {
    if (active.value) return;
    active.value = true;
    releaseDrive = fleet.lockAll(t('controls.title'));
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('blur', stopKeys);
    timer = setInterval(() => {
      // competition: outside the round the motors stay still, whatever the sliders show
      if (match.blocked) {
        if (!wasBlocked) stopAll();
        wasBlocked = true;
        return;
      }
      wasBlocked = false;
      pollPad();
      keySliders();
      runner.tick();
    }, TICK_MS);
  }
  function stopKeys() {
    keysDown.clear();
    for (const c of scheme.value?.controls ?? []) if (c.type === 'button') release(c.id);
  }
  async function stop() {
    if (!active.value) return;
    active.value = false;
    clearInterval(timer);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    document.removeEventListener('visibilitychange', onHidden);
    window.removeEventListener('blur', stopKeys);
    learning.value = null;
    await stopAll();
    releaseDrive?.();
    releaseDrive = null;
  }


  return {
    settings, scheme, values, learning, active, hubSlots, tiltSlots,
    clientOf, canTacho, portsOf, hubConnected, hubLabel,
    create, remove, duplicate, importScheme, exportScheme,
    addControl, removeControl, moveControl,
    set, press, release, stopAll, programRunning, paramValue: (name) => runner.paramValue(name),
    /** Parameter names of the current scheme, for the "remote value" block. */
    params: () => (scheme.value?.controls ?? []).map((c) => c.param).filter(Boolean), touch, setZero: (hub, port) => runner.setZero(hub, port),
    learn: (id, what) => ((learning.value = { id, what }), (padRest = null)),
    start, stop,
  };
});
