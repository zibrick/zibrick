// The RCX remote control (lib/rcxremote.js) through an RCX tower, next to the robot: its keys feed
// the robots (stores/fleet.js) like the joystick. A and C drive the left and right sides, B, the
// message keys and the sound key do Action, Stop stops everything.
import { defineStore } from 'pinia';
import { reactive, ref, markRaw } from 'vue';
import { RcxRemote } from '../lib/rcxremote.js';
import { RcxUsbTowerTransport, RcxSerialTowerTransport } from '../lib/rcx.js';
import { useFleetStore } from './fleet.js';
import { useLogStore } from './log.js';

export const useRcxRemoteStore = defineStore('rcxRemote', () => {
  const fleet = useFleetStore();
  const log = useLogStore();
  const state = reactive({ connected: false, connecting: false, error: null, keys: null });
  const remote = ref(null);
  const kinds = {
    usb: RcxUsbTowerTransport.isSupported() ? RcxUsbTowerTransport : null,
    serial: typeof navigator !== 'undefined' && 'serial' in navigator ? RcxSerialTowerTransport : null,
  };
  const supported = !!(kinds.usb || kinds.serial);

  function onKeys(k) {
    const was = state.keys ?? {};
    state.keys = k;
    if (k.stop) {
      fleet.stopAll();
      return fleet.input('rcxRemote', 0, 0);
    }
    // a fresh press of B, a message key or the sound key: Action (B backwards: the long one)
    if (k.b && k.b !== was.b) fleet.action(k.b < 0);
    if ((k.msg && k.msg !== was.msg) || (k.beep && !was.beep)) fleet.action(false);
    fleet.input('rcxRemote', (k.a - k.c) / 2, (k.a + k.c) / 2);
  }

  function gone() {
    remote.value = null;
    state.connected = false;
    state.keys = null;
    fleet.release('rcxRemote');
  }

  /** kind: 'usb' | 'serial', or a transport (tests). */
  async function connect(kind = 'usb') {
    state.connecting = true;
    state.error = null;
    try {
      const transport = typeof kind === 'string' ? new kinds[kind]() : kind;
      const r = markRaw(new RcxRemote(transport));
      r.ondisconnect = gone;
      r.onchange = onKeys;
      await r.connect();
      remote.value = r;
      state.connected = true;
    } catch (e) {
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
    await r?.disconnect().catch(() => {});
  }

  return { state, kinds, supported, connect, disconnect, remote };
});
