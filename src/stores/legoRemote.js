// The LEGO Powered Up remote (lib/legoremote.js), connected next to the robot:
// its buttons feed the robots (stores/fleet.js) like the joystick or a gamepad.
import { defineStore } from 'pinia';
import { reactive, ref, markRaw } from 'vue';
import { LegoRemote, remoteToStick, LEGO_COLOR } from '../lib/legoremote.js';
import { Lwp3BleTransport } from '../lib/lwp3.js';
import { persistedReactive } from '../composables/persisted.js';
import { useFleetStore } from './fleet.js';
import { useLogStore } from './log.js';
import { track } from '../lib/analytics.js';

export const useLegoRemoteStore = defineStore('legoRemote', () => {
  const fleet = useFleetStore(); // drives the robots the Drive tab drives (one, or all)
  const log = useLogStore();
  const settings = persistedReactive('legoRemote', { mode: 'tank' });
  const state = reactive({ connected: false, connecting: false, error: null, name: null, battery: null, buttons: { left: 0, right: 0, red: false, green: false } });
  const remote = ref(null);
  const supported = Lwp3BleTransport.isSupported();

  function onButtons() {
    const r = remote.value;
    if (!r) return;
    const b = r.buttons;
    const was = state.buttons;
    state.buttons = b;
    state.battery = r.battery;
    if (b.red && !was.red) fleet.stopAll();
    if (b.green && !was.green) fleet.action(false);
    // a red button held: stopped, whatever the other side does
    const v = b.red ? { x: 0, y: 0 } : remoteToStick(b, settings.mode);
    fleet.input('legoRemote', v.x, v.y);
  }

  function gone() {
    remote.value = null;
    state.connected = false;
    fleet.release('legoRemote'); // every robot: the target may have changed since
  }

  /** `transport`: for tests (the simulated remote); Bluetooth otherwise. */
  async function connect(transport = new Lwp3BleTransport()) {
    state.connecting = true;
    state.error = null;
    try {
      const r = markRaw(new LegoRemote(transport));
      r.ondisconnect = gone;
      await r.connect();
      r.onchange = onButtons;
      remote.value = r;
      state.connected = true;
      track('brick_connect', { brick_model: 'legoRemote88010', brick_family: 'poweredup', connection: transport instanceof Lwp3BleTransport ? 'ble' : 'sim' });
      state.name = (await r.getDeviceInfo()).name;
      state.battery = await r.getBatteryPct();
      r.setLight(LEGO_COLOR.green).catch(() => {});
    } catch (e) {
      // NotFoundError: the chooser was closed
      if (e.name !== 'NotFoundError') {
        state.error = e.message;
        log.error(e.message);
      }
    } finally {
      state.connecting = false;
    }
  }

  async function disconnect() {
    const r = remote.value;
    gone();
    await r?.t.close();
  }

  return { settings, state, supported, connect, disconnect, remote };
});
