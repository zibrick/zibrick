import { slotStore, slotKey } from './robotSlot.js';
import { reactive, ref, watch as vueWatch } from 'vue';
import { sensorDriver } from '../lib/sensors.js';
import { persistedReactive } from '../composables/persisted.js';
import { useConnectionStore } from './connection.js';
import { useLogStore } from './log.js';

const HISTORY = 120;
const TIMELINE_MS = 120000; // the chart keeps the last 2 minutes

// one per robot (stores/robotSlot.js)
export const useSensorsStore = slotStore('sensors', (slot) => () => {
  const conn = useConnectionStore(slot);
  const log = useLogStore();

  // ports: drivers of the selected brick model; byModel: what each other model had
  const settings = persistedReactive(slotKey('sensors', slot), { ports: ['none', 'none', 'none', 'none'], pollMs: 250, byModel: {} });
  settings.byModel ??= {};
  const values = reactive([]);
  const history = reactive([]);
  // every polling round: { t (ms), v: [value per port or null] }, for the chart and CSV
  const timeline = reactive([]);
  function pushTimeline() {
    const t = performance.now();
    timeline.push({ t, v: values.map((x) => (x && typeof x.value === 'number' ? x.value : null)) });
    while (timeline.length && t - timeline[0].t > TIMELINE_MS) timeline.shift();
  }
  const watchers = ref(0);
  let model = null;

  // the port count and allowed sensors follow the brick model; each model keeps its own setup
  vueWatch(
    () => conn.brick.id,
    (id) => {
      if (model && model !== id) {
        settings.byModel[model] = [...settings.ports];
        settings.ports = settings.byModel[id] ?? [];
      }
      model = id;
      const n = conn.brick.sensorPorts;
      settings.ports = Array.from({ length: n }, (_, p) => (allowed(settings.ports[p]) ? settings.ports[p] : 'none'));
      values.splice(0, values.length, ...Array(n).fill(null));
      history.splice(0, history.length, ...Array.from({ length: n }, () => []));
      timeline.splice(0);
    },
    { immediate: true },
  );

  const driver = (id) => sensorDriver(conn.brick, id);
  const label = (id) => driver(id)?.label ?? id;

  /** Can this sensor driver be used on the selected brick model? */
  function allowed(id) {
    return !!sensorDriver(conn.brick, id) && conn.brick.sensors.includes(id);
  }

  async function configure(port, driverId = settings.ports[port]) {
    settings.ports[port] = allowed(driverId) ? driverId : 'none';
    values[port] = null;
    history[port].splice(0);
    for (const r of timeline) r.v[port] = null;
    await conn.run((n) => driver(settings.ports[port]).configure(n, port));
  }

  /** Read one port right now (used by polling and by block programs). */
  async function read(port) {
    const n = conn.nxt;
    if (!n) return null;
    const v = await driver(settings.ports[port]).read(n, port);
    values[port] = v;
    if (v) {
      history[port].push(v.value);
      if (history[port].length > HISTORY) history[port].shift();
    }
    return v;
  }

  conn.addPoller({
    id: 'sensors',
    interval: () => settings.pollMs,
    enabled: () => watchers.value > 0 && conn.can('sensors') && settings.ports.some((p) => p !== 'none'),
    async run() {
      for (let p = 0; p < settings.ports.length; p++) if (settings.ports[p] !== 'none') await read(p);
      pushTimeline();
    },
  });

  /**
   * Models that recognise their sensors (EV3): set each port to what is plugged in,
   * keeping the chosen mode when it fits (a color sensor may stay on "reflected light").
   * Returns the number of ports that changed.
   */
  async function detect() {
    const n = conn.nxt;
    if (!n || !conn.can('sensorDetect')) return 0;
    let changed = 0;
    for (let p = 0; p < settings.ports.length; p++) {
      const fits = (await n.detectSensor(p).catch(() => null))?.filter(allowed);
      if (!fits) continue;
      const id = fits.includes(settings.ports[p]) ? settings.ports[p] : (fits[0] ?? 'none');
      if (id !== settings.ports[p]) {
        settings.ports[p] = id;
        values[p] = null;
        history[p].splice(0);
        changed++;
      }
    }
    return changed;
  }

  conn.onConnected(async () => {
    if (!conn.can('sensors')) return;
    await detect();
    for (let p = 0; p < settings.ports.length; p++) {
      if (settings.ports[p] !== 'none') await configure(p).catch((e) => log.error(e.message));
    }
  });
  conn.onDisconnected(() => {
    values.fill(null);
  });

  function watch() {
    watchers.value++;
    return () => watchers.value--;
  }

  return { settings, values, history, timeline, allowed, label, configure, read, detect, watch };
});
