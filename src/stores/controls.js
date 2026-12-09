// "My remote" (lib/controls.js): schemes of on-screen controls for one's own build, and the extra
// hubs they drive next to the main brick. While the remote is on the screen it owns the motors:
// the Drive tab's inputs (joystick, keyboard, gamepad) are paused (drive.lock).
import { defineStore } from 'pinia';
import { reactive, ref, computed, markRaw, watch } from 'vue';
import { BRICKS, brickIds, brickHas } from '../lib/bricks/index.js';
import { ControlsRunner, newScheme, cleanScheme, nextHubKey, control as makeControl, shape } from '../lib/controls.js';
import { VirtualHub } from '../lib/virtualhub.js';
import { persistedReactive } from '../composables/persisted.js';
import { useConnectionStore } from './connection.js';
import { useDriveStore } from './drive.js';
import { useLogStore } from './log.js';
import { t, tr } from '../i18n/index.js';
import { track } from '../lib/analytics.js';
import { useMatchStore } from './match.js';

const TICK_MS = 50;
const KEY_SLIDE = 0.08; // a slider driven by keys moves this much per tick

export const useControlsStore = defineStore('controls', () => {
  const conn = useConnectionStore();
  const drive = useDriveStore();
  const log = useLogStore();

  const settings = persistedReactive('controls', { schemes: [], current: null, deadzone: 0.1, curve: 'linear' });
  settings.schemes = settings.schemes.flatMap((s) => {
    try {
      return [cleanScheme(s)];
    } catch {
      return [];
    }
  });
  const scheme = computed(() => settings.schemes.find((s) => s.id === settings.current) ?? settings.schemes[0] ?? null);

  // ---- extra hubs: key → { model, status, client, name, battery, virtual }
  const hubs = reactive({});
  const hubModels = computed(() => brickIds().map((id) => BRICKS[id]).filter((b) => brickHas(b, 'motors')));
  const modelOf = (key) => (key === 'main' ? conn.brick : BRICKS[scheme.value?.hubs.find((h) => h.key === key)?.model]);
  const clientOf = (key) => (key === 'main' ? conn.nxt : hubs[key]?.client ?? null);
  const canTacho = (key) => (key === 'main' ? conn.can('tacho') : !!hubs[key]?.virtual || brickHas(modelOf(key), 'tacho'));
  const portsOf = (key) => modelOf(key)?.motorPorts ?? [];
  const hubConnected = (key) => (key === 'main' ? conn.connected : hubs[key]?.status === 'connected');
  /** Ways to connect an extra hub of this model: its real transports (not the shared simulator) + 'virtual'. */
  const kindsFor = (model) => {
    const T = BRICKS[model]?.transports ?? {};
    return [...Object.keys(T).filter((k) => k !== 'sim' && (T[k].isSupported?.() ?? true)), 'virtual'];
  };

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

  async function connectHub(key, kind) {
    const h = scheme.value?.hubs.find((x) => x.key === key);
    const b = BRICKS[h?.model];
    if (!b || hubs[key]?.status === 'connecting' || hubs[key]?.status === 'connected') return;
    const virtual = kind === 'virtual';
    hubs[key] = { model: h.model, status: 'connecting', client: null, name: null, battery: null, virtual };
    let client;
    try {
      if (virtual) client = markRaw(new VirtualHub({ ports: b.motorPorts.length }));
      else client = markRaw(b.create(new b.transports[kind]()));
      client.ondisconnect = () => gone(key, true);
      client.onunsolicited = () => {};
      await client.connect();
      hubs[key].client = client;
      hubs[key].status = 'connected';
      hubs[key].name = virtual ? t('controls.virtualHub') : ((await client.getDeviceInfo().catch(() => null))?.name ?? tr(b.title));
      readBattery(key);
      if (!virtual) track('brick_connect', { brick_model: b.id, brick_family: b.family, connection: `${kind}-extra` });
    } catch (e) {
      client && (client.ondisconnect = null);
      delete hubs[key];
      if (e.name !== 'NotFoundError') log.error(t('log.connectFailed', { msg: e.message }));
    }
  }

  function gone(key, lost) {
    if (!hubs[key]) return;
    runner.forgetHub(key);
    delete hubs[key];
    if (lost) log.error(t('controls.hubLost', { key: hubLabel(key) }));
  }

  async function disconnectHub(key) {
    const c = hubs[key]?.client;
    if (c) c.ondisconnect = null;
    gone(key, false);
    await c?.stopAllMotors().catch(() => {});
    await c?.disconnect().catch(() => {});
  }

  async function readBattery(key) {
    const h = hubs[key];
    const b = BRICKS[h?.model];
    if (!h?.client || h.virtual) return;
    try {
      if (brickHas(b, 'batteryPct')) h.battery = `${await h.client.getBatteryPct()} %`;
      else if (brickHas(b, 'battery')) h.battery = t('common.volts', { v: ((await h.client.getBatteryMv()) / 1000).toFixed(1) });
    } catch {}
  }

  /** A short name for a hub: the main brick's model, or "2 · Technic Hub". */
  function hubLabel(key) {
    if (key === 'main') return `1 · ${tr(conn.brick.title)}`;
    const i = scheme.value?.hubs.findIndex((h) => h.key === key) ?? -1;
    const b = modelOf(key);
    return `${i + 2} · ${b ? tr(b.title) : '?'}`;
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
    const s = cleanScheme(data?.zibrick === 'remote' ? data.scheme : data);
    if (settings.schemes.some((x) => x.id === s.id)) s.id = cleanScheme({ ...s, id: undefined }).id;
    settings.schemes.push(s);
    settings.current = s.id;
    return s;
  }
  const exportScheme = (s) => JSON.stringify({ zibrick: 'remote', version: 1, scheme: s }, null, 1);

  function addHub(model) {
    const s = scheme.value;
    if (!s || !BRICKS[model]) return null;
    const key = nextHubKey(s);
    s.hubs.push({ key, model });
    return key;
  }
  async function removeHub(key) {
    const s = scheme.value;
    await disconnectHub(key);
    s.hubs = s.hubs.filter((h) => h.key !== key);
    for (const c of s.controls) c.outputs = c.outputs.filter((o) => o.hub !== key);
  }
  function addControl(type) {
    const s = scheme.value;
    const c = makeControl({ type, outputs: [] });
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
    runner.press(id);
    syncValues();
  }
  function release(id) {
    runner.release(id);
    syncValues();
  }
  async function stopAll() {
    keysDown.clear();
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
          set(c.id, Math.round(v * 100) / 100);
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
      if (dir) set(c.id, Math.max(-1, Math.min(1, Math.round((v + dir * KEY_SLIDE) * 100) / 100)));
      else if (c.spring && v && !padHeld.has(c.id) && !touched.has(c.id) && keyMoved.has(c.id)) set(c.id, Math.abs(v) <= KEY_SLIDE * 2 ? 0 : v - Math.sign(v) * KEY_SLIDE * 2);
      if (dir) keyMoved.add(c.id);
      else if (!v) keyMoved.delete(c.id);
    }
  }
  const keyMoved = new Set();
  const touched = new Set(); // sliders held by a finger: keys and gamepads don't spring them back
  const touch = (id, on) => (on ? touched.add(id) : touched.delete(id));

  // ---- running while the remote is on the screen
  const active = ref(false);
  let timer = null;
  let releaseDrive = null;
  let batteryTimer = null;
  let wasBlocked = false;
  const match = useMatchStore();
  function start() {
    if (active.value) return;
    active.value = true;
    releaseDrive = drive.lock(t('controls.title'));
    drive.releaseAllInputs();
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
    batteryTimer = setInterval(() => Object.keys(hubs).forEach(readBattery), 15000);
  }
  function stopKeys() {
    keysDown.clear();
    for (const c of scheme.value?.controls ?? []) if (c.type === 'button') release(c.id);
  }
  async function stop() {
    if (!active.value) return;
    active.value = false;
    clearInterval(timer);
    clearInterval(batteryTimer);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    document.removeEventListener('visibilitychange', onHidden);
    window.removeEventListener('blur', stopKeys);
    learning.value = null;
    await stopAll();
    releaseDrive?.();
    releaseDrive = null;
  }

  // the main brick reconnected: the runner sends everything again
  conn.onConnected(() => runner.forgetHub('main'));
  conn.onDisconnected(() => runner.forgetHub('main'));

  return {
    settings, scheme, hubs, hubModels, values, learning, active,
    modelOf, clientOf, canTacho, portsOf, hubConnected, kindsFor, hubLabel,
    connectHub, disconnectHub, create, remove, duplicate, importScheme, exportScheme,
    addHub, removeHub, addControl, removeControl, moveControl,
    set, press, release, stopAll, touch, setZero: (hub, port) => runner.setZero(hub, port),
    learn: (id, what) => ((learning.value = { id, what }), (padRest = null)),
    start, stop,
  };
});
