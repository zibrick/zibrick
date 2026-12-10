// The EV3 IR beacon as a remote: its buttons, read by the IR sensor, feed the drive store like the
// joystick (red buttons — left side, blue — right side, the big beacon button — stop). Any channel.
import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { irToTracks } from '../lib/irbeacon.js';
import { remoteToStick } from '../lib/legoremote.js';
import { persistedReactive } from '../composables/persisted.js';
import { useConnectionStore } from './connection.js';
import { useDriveStore } from './drive.js';
import { useSensorsStore } from './sensors.js';

const IR_DRIVERS = ['irRemote', 'infrared', 'irBeacon'];

export const useIrRemoteStore = defineStore('irRemote', () => {
  const conn = useConnectionStore();
  const drive = useDriveStore();
  const sensors = useSensorsStore();
  const settings = persistedReactive('irRemote', { on: false });
  const available = computed(() => conn.connected && conn.can('sensor:irRemote'));
  /** The port of the IR sensor (−1: none set up or detected). */
  const port = computed(() => sensors.settings.ports.findIndex((id) => IR_DRIVERS.includes(id)));
  const active = computed(() => settings.on && available.value && port.value >= 0);
  const held = ref([]); // the codes of the 4 channels
  let stopWas = false;

  function release() {
    held.value = [];
    stopWas = false;
    drive.setInput('irRemote', 0, 0);
  }

  async function poll() {
    const p = port.value;
    if (sensors.settings.ports[p] !== 'irRemote') await sensors.configure(p, 'irRemote');
    const v = await sensors.read(p);
    const codes = v?.codes ?? [];
    held.value = codes;
    const { left, right, stop } = irToTracks(codes);
    if (stop && !stopWas) drive.stopAll();
    stopWas = stop;
    const s = stop ? { x: 0, y: 0 } : remoteToStick({ left, right }, 'tank');
    drive.setInput('irRemote', s.x, s.y);
  }

  // not while a program or "My remote" holds the robot: they may use the sensor themselves
  conn.addPoller({ id: 'irRemote', interval: 100, enabled: () => active.value && !drive.lockedBy, run: poll });
  watch(active, (on) => on || release());
  watch(() => drive.lockedBy, (by) => by && release());

  return { settings, available, port, active, held };
});
