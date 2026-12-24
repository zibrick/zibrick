// Connection to the brick + extension points for every other store:
//
//   conn.brick                     the selected brick model (lib/bricks): ports, sensors, features
//   conn.can(need)                 does the selected model support a feature / 'sensor:<id>'?
//   conn.canProgram(need)          …or can a block program do it (on the brick, for hubPrograms)?
//   conn.battery                   { text, short, color, icon, low } of the last reading, or null
//   conn.lost                      transport kind of a link that dropped by itself (null otherwise)
//   conn.progress                  { step, done?, total? } while a long connect goes on (client's onprogress)
//   conn.setModel(id)              switch model (disconnects first)
//   conn.nxt                       the connected client of that model (null when disconnected);
//                                  named after the first model, see the client contract in lib/bricks
//   conn.run(nxt => ...)           run a command, errors go to the log
//   conn.onConnected(fn)           fn(nxt) after connecting; returns unsubscribe
//   conn.onDisconnected(fn)
//   conn.onMessage(fn)             unsolicited telegrams from the brick
//   conn.addPoller({ id, interval, enabled, run })
//                                  periodic work sharing one request loop, so
//                                  a slow Bluetooth link never gets flooded
import { slotStore, slotKey } from './robotSlot.js';
import { ref, shallowRef, computed, markRaw } from 'vue';
import { BRICKS, brickIds, brickHas, brickCanProgram } from '../lib/bricks/index.js';
import { Emitter } from '../lib/emitter.js';
import { persistedReactive } from '../composables/persisted.js';
import { useLogStore } from './log.js';
import { useSensorsStore } from './sensors.js';
import { t } from '../i18n/index.js';
import { track } from '../lib/analytics.js';
import { haptic } from '@/lib/haptics.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LEVELS = [
  { color: 'negative', icon: 'battery_alert', low: true },
  { color: 'warning', icon: 'battery_3_bar', low: false },
  { color: 'positive', icon: 'battery_full', low: false },
];

// one per robot (stores/robotSlot.js): useConnectionStore(slot)
export const useConnectionStore = slotStore('connection', (slot) => () => {
  const log = useLogStore();
  const events = markRaw(new Emitter());

  // ---- brick model ----
  const settings = persistedReactive(slotKey('connection', slot), { model: 'nxt' });
  const brick = computed(() => BRICKS[settings.model] ?? BRICKS[brickIds()[0]]);
  const models = computed(() => brickIds().map((id) => BRICKS[id]));
  const can = (need) => brickHas(brick.value, need);
  const canProgram = (need) => brickCanProgram(brick.value, need);

  const nxt = shallowRef(null);
  const status = ref('disconnected'); // disconnected | connecting | connected
  const transportLabel = ref('');
  const transportKind = ref(null);
  const isSim = computed(() => transportKind.value === 'sim');
  const connected = computed(() => status.value === 'connected');
  // which ways of connecting work in this browser, for the selected model
  const support = computed(() => {
    const kinds = Object.fromEntries(
      Object.entries(brick.value.transports).map(([kind, T]) => [kind, T.isSupported ? T.isSupported() : true]),
    );
    const real = Object.entries(kinds).some(([kind, ok]) => kind !== 'sim' && ok);
    return { ...kinds, real, secure: window.isSecureContext };
  });

  // brick info
  const device = ref(null);
  const firmware = ref(null);
  // the way of connecting of a link that dropped by itself (not by "Disconnect"), until the next connect
  const lost = ref(null);
  // the steps of a long connect, as the client reports them (Pybricks: its program going to the hub)
  const progress = ref(null);
  const batteryMv = ref(null);
  const batteryPct = ref(null);
  // every reading since connecting, for the battery chart: [{ t: ms since connect, v: mV or % }]
  const batteryLog = shallowRef([]);
  const BATTERY_LOG_MAX = 3000; // 12 h at the slow rate
  let connectedAt = 0;
  let batteryWatchers = 0; // the battery window is open: read often
  const watchBattery = () => {
    batteryWatchers++;
    return () => batteryWatchers--;
  };
  // one battery readout for every model: volts (levels per model: NXT 6×AA ≈ 9 V full, < 6.5 V low) or percent
  const battery = computed(() => {
    if (batteryMv.value) {
      const mv = batteryMv.value;
      const { low, ok } = brick.value.batteryLevels;
      const level = mv < low ? 0 : mv < ok ? 1 : 2;
      const v = (mv / 1000).toFixed(1);
      return { text: t('common.volts', { v: (mv / 1000).toFixed(2) }), short: t('common.volts', { v }), ...LEVELS[level] };
    }
    if (batteryPct.value != null) {
      const p = batteryPct.value;
      return { text: `${p} %`, short: `${p} %`, ...LEVELS[p < 15 ? 0 : p < 40 ? 1 : 2] };
    }
    return null;
  });

  async function connect(kind = Object.keys(brick.value.transports)[0]) {
    if (status.value !== 'disconnected') return;
    let transport, n;
    const T = brick.value.transports[kind];
    if (!T) throw new Error(`${brick.value.id}: no transport "${kind}"`);
    // the simulated brick: this robot's body on the field, with the sensors set up on the Sensors
    // tab (the EV3 simulator uses them)
    transport = kind === 'sim' ? new T({ robot: slot, sensors: [...useSensorsStore(slot).settings.ports] }) : new T();
    n = markRaw(brick.value.create(transport));
    n.ondisconnect = () => {
      haptic('lost');
      lost.value = kind; // the link dropped by itself: the header and the big alert show it
      log.error(t('log.connectionLost'));
      teardown();
    };
    n.onunsolicited = (msg) => events.emit('message', msg, n);
    n.onprogress = (p) => (progress.value = p);
    status.value = 'connecting';
    lost.value = null;
    progress.value = null;
    try {
      await n.connect();
    } catch (e) {
      status.value = 'disconnected';
      progress.value = null;
      // the link may be open already (the hub didn't answer its first questions): close it,
      // so the hub is free again and its "disconnected" doesn't reach a later connection
      n.ondisconnect = null;
      try {
        await transport.close?.();
      } catch {}
      if (e.name !== 'NotFoundError') {
        log.error(t('log.connectFailed', { msg: e.message }));
        track('brick_connect_failed', { brick_model: brick.value.id, brick_family: brick.value.family, connection: kind, error: e.name });
      }
      throw e;
    }
    nxt.value = n;
    progress.value = null;
    transportLabel.value = transport.label;
    transportKind.value = kind;
    status.value = 'connected';
    connectedAt = performance.now();
    batteryLog.value = [];
    haptic('connect');
    log.info(t('log.connected', { v: transport.label }));
    // which kits are popular: model, family and the way of connecting ('sim' = the simulator)
    track('brick_connect', { brick_model: brick.value.id, brick_family: brick.value.family, connection: slot === 1 ? kind : `${kind}-extra` });
    await refreshInfo();
    if (nxt.value !== n) return; // the link dropped while asking
    events.emit('connected', n);
    startPolling();
  }

  async function refreshInfo() {
    const n = nxt.value;
    if (!n) return;
    try {
      firmware.value = (await n.getFirmwareVersion?.()) ?? null;
    } catch (e) {
      log.warn(t('log.firmwareError', { msg: e.message }));
    }
    try {
      device.value = await n.getDeviceInfo();
      log.info(device.value.btAddress ? t('log.brickInfo', { name: device.value.name, addr: device.value.btAddress }) : t('log.brickName', { name: device.value.name }));
    } catch (e) {
      log.warn(t('log.brickInfoError', { msg: e.message }));
    }
    await readBattery(n).catch(() => {});
  }

  async function readBattery(n) {
    if (can('battery')) batteryMv.value = await n.getBatteryMv();
    if (can('batteryPct')) batteryPct.value = await n.getBatteryPct();
    const v = can('battery') ? batteryMv.value : batteryPct.value;
    if (v != null && v > 0) batteryLog.value = [...batteryLog.value.slice(-(BATTERY_LOG_MAX - 1)), { t: performance.now() - connectedAt, v }];
  }

  async function setModel(id) {
    if (!BRICKS[id] || id === settings.model) return;
    await disconnect();
    lost.value = null;
    settings.model = id;
  }

  function teardown() {
    const was = nxt.value;
    nxt.value = null;
    status.value = 'disconnected';
    transportLabel.value = '';
    transportKind.value = null;
    device.value = null;
    firmware.value = null;
    batteryMv.value = null;
    batteryPct.value = null;
    if (was) events.emit('disconnected');
  }

  async function disconnect() {
    const n = nxt.value;
    if (!n) return;
    n.ondisconnect = null; // asked for: not a "connection lost", whatever the client reports
    lost.value = null;
    teardown();
    await n.disconnect();
    log.info(t('log.disconnected'));
  }

  /** Run fn(nxt) if connected; log failures instead of throwing. */
  async function run(fn, { rethrow = false } = {}) {
    const n = nxt.value;
    if (!n) return undefined;
    try {
      return await fn(n);
    } catch (e) {
      log.error(e.message);
      if (rethrow) throw e;
      return undefined;
    }
  }

  // ---- polling scheduler ----
  const pollers = new Map();
  let polling = false;

  /**
   * poller: { id, interval: number | () => number (ms), enabled?: () => boolean, run: async (nxt) => void }
   * Returns a function that removes it.
   */
  function addPoller(p) {
    pollers.set(p.id, { enabled: () => true, ...p, last: 0, failures: 0 });
    return () => pollers.delete(p.id);
  }

  async function startPolling() {
    if (polling) return;
    polling = true;
    while (connected.value) {
      const now = performance.now();
      let next = now + 500;
      for (const p of pollers.values()) {
        const interval = typeof p.interval === 'function' ? p.interval() : p.interval;
        if (!p.enabled()) continue;
        if (now - p.last >= interval) {
          p.last = performance.now();
          try {
            await p.run(nxt.value);
            p.failures = 0;
          } catch (e) {
            if (!connected.value) break;
            if (++p.failures <= 3) log.warn(t('log.pollError', { id: p.id, msg: e.message }));
          }
        }
        next = Math.min(next, p.last + interval);
      }
      await sleep(Math.max(15, next - performance.now()));
    }
    polling = false;
  }

  addPoller({
    id: 'battery',
    // percent comes with telemetry: cheap; the open battery chart wants the sag under load
    interval: () => (batteryWatchers > 0 ? 1000 : can('batteryPct') ? 5000 : 15000),
    enabled: () => can('battery|batteryPct'),
    run: readBattery,
  });

  return {
    slot, settings, brick, models, can, canProgram, setModel,
    nxt, status, connected, lost, progress, transportLabel, transportKind, isSim, support, device, firmware, batteryMv, batteryPct, battery, batteryLog, watchBattery,
    connect, disconnect, refreshInfo, run, addPoller,
    onConnected: (fn) => events.on('connected', fn),
    onDisconnected: (fn) => events.on('disconnected', fn),
    onMessage: (fn) => events.on('message', fn),
  };
});
