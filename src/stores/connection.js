// Connection to the brick + extension points for every other store:
//
//   conn.brick                     the selected brick model (lib/bricks): ports, sensors, features
//   conn.can(need)                 does the selected model support a feature / 'sensor:<id>'?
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
import { defineStore } from 'pinia';
import { ref, shallowRef, computed, markRaw } from 'vue';
import { BRICKS, brickIds, brickHas } from '../lib/bricks/index.js';
import { Emitter } from '../lib/emitter.js';
import { persistedReactive } from '../composables/persisted.js';
import { useLogStore } from './log.js';
import { t } from '../i18n/index.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const useConnectionStore = defineStore('connection', () => {
  const log = useLogStore();
  const events = markRaw(new Emitter());

  // ---- brick model ----
  const settings = persistedReactive('connection', { model: 'nxt' });
  const brick = computed(() => BRICKS[settings.model] ?? BRICKS[brickIds()[0]]);
  const models = computed(() => brickIds().map((id) => BRICKS[id]));
  const can = (need) => brickHas(brick.value, need);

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
  const batteryMv = ref(null);

  async function connect(kind = Object.keys(brick.value.transports)[0]) {
    if (status.value !== 'disconnected') return;
    const T = brick.value.transports[kind];
    if (!T) throw new Error(`${brick.value.id}: no transport "${kind}"`);
    const transport = new T();
    const n = markRaw(brick.value.create(transport));
    n.ondisconnect = () => {
      log.error(t('log.connectionLost'));
      teardown();
    };
    n.onunsolicited = (msg) => events.emit('message', msg, n);
    status.value = 'connecting';
    try {
      await n.connect();
    } catch (e) {
      status.value = 'disconnected';
      if (e.name !== 'NotFoundError') log.error(t('log.connectFailed', { msg: e.message }));
      throw e;
    }
    nxt.value = n;
    transportLabel.value = transport.label;
    transportKind.value = kind;
    status.value = 'connected';
    log.info(t('log.connected', { v: transport.label }));
    await refreshInfo();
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
    if (can('battery')) {
      try {
        batteryMv.value = await n.getBatteryMv();
      } catch {}
    }
  }

  async function setModel(id) {
    if (!BRICKS[id] || id === settings.model) return;
    await disconnect();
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
    if (was) events.emit('disconnected');
  }

  async function disconnect() {
    const n = nxt.value;
    if (!n) return;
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
    interval: 15000,
    enabled: () => can('battery'),
    run: async (n) => (batteryMv.value = await n.getBatteryMv()),
  });

  return {
    settings, brick, models, can, setModel,
    nxt, status, connected, transportLabel, transportKind, isSim, support, device, firmware, batteryMv,
    connect, disconnect, refreshInfo, run, addPoller,
    onConnected: (fn) => events.on('connected', fn),
    onDisconnected: (fn) => events.on('disconnected', fn),
    onMessage: (fn) => events.on('message', fn),
  };
});
