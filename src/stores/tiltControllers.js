// Tilt controllers connected next to the robot (second Bluetooth link), like the LEGO remote:
//   mario     LEGO Mario / Luigi / Peach (lib/mario.js): tilt to drive; standing on red = stop,
//             on green = Action
//   microbit  BBC micro:bit (lib/microbit.js): tilt to drive; A = Action, B = stop
// The position at connect is the middle (lib/tiltstick.js); "calibrate" sets it again.
import { defineStore } from 'pinia';
import { reactive, markRaw } from 'vue';
import { LegoMario } from '../lib/mario.js';
import { Microbit } from '../lib/microbit.js';
import { Lwp3BleTransport } from '../lib/lwp3.js';
import { tiltToStick } from '../lib/tiltstick.js';
import { persistedReactive } from '../composables/persisted.js';
import { useFleetStore } from './fleet.js';
import { useLogStore } from './log.js';
import { track } from '../lib/analytics.js';

const KINDS = {
  mario: { create: () => new LegoMario(new Lwp3BleTransport()), model: 'legoMario', family: 'poweredup', defaults: { swap: false, flipX: false, flipY: false } },
  microbit: { create: () => new Microbit(), model: 'microbit', family: 'other', defaults: { swap: false, flipX: false, flipY: true } },
};

export const useTiltControllersStore = defineStore('tiltControllers', () => {
  const fleet = useFleetStore(); // drives the robots the Drive tab drives (one, or all)
  const log = useLogStore();
  const settings = persistedReactive('tiltControllers', { mario: { ...KINDS.mario.defaults }, microbit: { ...KINDS.microbit.defaults } });
  const supported = Lwp3BleTransport.isSupported();
  const ctl = {};
  const state = reactive({});
  for (const kind of Object.keys(KINDS)) state[kind] = { connected: false, connecting: false, error: null, name: null, color: null, stick: { x: 0, y: 0 } };

  function update(kind) {
    const c = ctl[kind];
    const st = state[kind];
    if (!c) return;
    const g = c.accel;
    if (g && !c.ref) c.ref = { ...g };
    st.stick = tiltToStick(g, c.ref, settings[kind]);
    let stop = false;
    if (kind === 'mario') {
      const color = c.color;
      if (color !== st.color) {
        if (color === 'red') fleet.stopAll();
        if (color === 'green') fleet.action(false);
      }
      st.color = color;
      stop = color === 'red';
    } else {
      const b = c.buttons;
      if (b.a && !c.lastA) fleet.action(false);
      if (b.b && !c.lastB) fleet.stopAll();
      c.lastA = b.a;
      c.lastB = b.b;
      stop = !!b.b;
    }
    fleet.input(kind, stop ? 0 : st.stick.x, stop ? 0 : st.stick.y);
  }

  function gone(kind) {
    delete ctl[kind];
    state[kind].connected = false;
    fleet.release(kind); // every robot: the target may have changed since
  }

  async function connect(kind) {
    const st = state[kind];
    st.connecting = true;
    st.error = null;
    try {
      const c = markRaw(KINDS[kind].create());
      c.ondisconnect = () => gone(kind);
      await c.connect();
      ctl[kind] = c;
      c.onchange = () => update(kind);
      st.connected = true;
      st.name = c.name ?? (await c.getDeviceInfo?.())?.name ?? kind;
      track('brick_connect', { brick_model: KINDS[kind].model, brick_family: KINDS[kind].family, connection: 'ble' });
      c.showText?.('Z')?.catch?.(() => {});
    } catch (e) {
      if (e.name !== 'NotFoundError') {
        st.error = e.message;
        log.error(e.message);
      }
    } finally {
      st.connecting = false;
    }
  }

  /** the present position becomes the middle */
  function calibrate(kind) {
    const c = ctl[kind];
    if (c?.accel) c.ref = { ...c.accel };
    update(kind);
  }

  async function disconnect(kind) {
    const c = ctl[kind];
    gone(kind);
    await (c?.t ? c.t.close() : c?.disconnect());
  }

  return { settings, state, supported, connect, disconnect, calibrate };
});
