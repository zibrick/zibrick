// A DualSense connected over WebHID (lib/dualsense.js): its light bar shows the color of the robot
// it drives (red when that robot's link is lost), the player lights its number, the L2 / R2 triggers
// push back like pedals when the robot is a car, and the app's rumbles go to it. Its buttons and
// sticks go into the gamepad list (lib/gamepads.js), so it drives as before.
import { defineStore } from 'pinia';
import { reactive, computed, watch, markRaw } from 'vue';
import { HID_FILTERS, outputCommon, outputReport, parseInput, triggerResistance, PLAYER_LIGHTS } from '../lib/dualsense.js';
import { setVirtualPad, setRumble } from '../lib/gamepads.js';
import { accentColor } from '../lib/theme.js';
import { useFleetStore, ROBOT_COLORS } from './fleet.js';
import { useThemeStore } from './theme.js';
import { useLogStore } from './log.js';

const NAME = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)';
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

export const useDualSenseStore = defineStore('dualsense', () => {
  const fleet = useFleetStore();
  const theme = useThemeStore();
  const log = useLogStore();
  const supported = typeof navigator !== 'undefined' && 'hid' in navigator;
  const state = reactive({ connected: false, connecting: false, bluetooth: false, battery: null, error: null });
  let device = null;
  let seq = 0;
  let rumbleUntil = 0;
  let rumbleTimer = null;
  let sending = Promise.resolve();

  // the robot this pad drives: its own in per-player mode, else the first target
  const slot = computed(() => (fleet.settings.perPlayer ? fleet.playerSlot(0) : fleet.targets[0]) ?? 1);
  const effects = computed(() => {
    const c = fleet.conn(slot.value);
    const color = slot.value === 1 ? accentColor(theme.settings.accent, true) : ROBOT_COLORS[slot.value];
    const light = c.lost ? [255, 0, 40] : c.connected ? hex(color) : [24, 24, 32];
    const car = c.connected && fleet.drive(slot.value).isCar;
    const pedal = car ? triggerResistance(2, 3) : triggerResistance(0, 0);
    return { light, player: PLAYER_LIGHTS[slot.value - 1] ?? 0, l2: pedal, r2: pedal };
  });

  function send(extra = {}) {
    if (!device?.opened) return;
    const on = Date.now() < rumbleUntil;
    const { id, data } = outputReport(outputCommon({ ...effects.value, takeLights: true, rumble: on ? [200, 120] : [0, 0], ...extra }), state.bluetooth, seq++);
    sending = sending.then(() => device?.sendReport(id, data)).catch(() => {});
    return sending;
  }
  watch(effects, () => send(), { deep: true });

  function rumble(ms) {
    rumbleUntil = Date.now() + ms;
    send();
    clearTimeout(rumbleTimer);
    rumbleTimer = setTimeout(() => send(), ms + 20);
  }

  function onReport(e) {
    const data = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
    const p = parseInput(e.reportId, data, state.bluetooth);
    if (!p) return;
    if (p.battery != null) state.battery = p.battery;
    setVirtualPad({ id: NAME, index: 9, mapping: 'standard', connected: true, timestamp: performance.now(), axes: p.axes, buttons: p.buttons });
  }

  async function open(d) {
    if (!d.opened) await d.open();
    device = markRaw(d);
    state.bluetooth = d.collections.some((c) => (c.inputReports ?? []).some((r) => r.reportId === 0x31));
    d.addEventListener('inputreport', onReport);
    state.connected = true;
    setRumble(rumble);
    await send();
  }

  async function connect() {
    state.connecting = true;
    state.error = null;
    try {
      const [d] = await navigator.hid.requestDevice({ filters: HID_FILTERS });
      if (d) await open(d);
    } catch (e) {
      state.error = e.message;
      log.error(e.message);
    } finally {
      state.connecting = false;
    }
  }

  function gone() {
    device?.removeEventListener('inputreport', onReport);
    device = null;
    state.connected = false;
    state.battery = null;
    setVirtualPad(null);
    setRumble(null);
  }

  async function disconnect() {
    const d = device;
    if (d?.opened) await send({ light: [0, 0, 0], player: 0, l2: triggerResistance(), r2: triggerResistance(), takeLights: false });
    gone();
    await d?.close().catch(() => {});
  }

  if (supported) {
    // a pad allowed before opens by itself; one unplugged lets go
    navigator.hid.getDevices().then((list) => list.find((d) => HID_FILTERS.some((f) => f.vendorId === d.vendorId && f.productId === d.productId))).then((d) => d && open(d)).catch(() => {});
    navigator.hid.addEventListener('disconnect', (e) => e.device === device && gone());
  }

  return { supported, state, connect, disconnect };
});
