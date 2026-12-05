// Driving: input sources → motor commands.
// Any input source (joystick, keyboard, gamepad, tilt, or a new one) calls
// setInput(source, x, y); the strongest deflection wins. Subscribers to
// onCommand() see every motor/action command (used by the macro recorder).
import { defineStore } from 'pinia';
import { reactive, computed, ref, markRaw, watch } from 'vue';
import { ROBOTS, robotsFor } from '../lib/robots.js';
import { joystickToMotors } from '../lib/drive.js';
import { Emitter } from '../lib/emitter.js';
import { persistedReactive } from '../composables/persisted.js';
import { useConnectionStore } from './connection.js';
import { useLogStore } from './log.js';
import { t } from '../i18n/index.js';

const TICK_MS = 50;

export const useDriveStore = defineStore('drive', () => {
  const conn = useConnectionStore();
  const log = useLogStore();
  const events = markRaw(new Emitter());

  const settings = persistedReactive('drive', {
    robot: 'shooterbot',
    deadzone: 0.15,
    maxSpeed: 100,
    invertTurn: false,
    keyboard: true,
    gamepad: true,
    tilt: false,
    tiltSensitivity: 1,
    // motor wiring found by the connection wizard; overrides the model's ports
    wiring: null, // { left, right, action, dirLeft, dirRight }
    // wheel size per robot id, corrected by the user for turns by angle: { [robot]: { wheel, axle } }
    size: {},
  });
  settings.size ??= {};
  // the chosen robot must be buildable from the selected brick model;
  // each model remembers its own robot (and wiring) for when it is chosen again
  settings.byModel ??= {};
  let restoredWiring = null;
  watch(
    () => conn.brick.id,
    (id, old) => {
      if (old) settings.byModel[old] = { robot: settings.robot, wiring: settings.wiring };
      const ok = robotsFor(id);
      const saved = settings.byModel[id];
      if (saved && ok.includes(saved.robot)) {
        restoredWiring = saved.wiring ?? null;
        if (settings.robot === saved.robot) settings.wiring = restoredWiring;
        settings.robot = saved.robot;
      } else if (!ok.includes(settings.robot)) settings.robot = ok[0];
    },
    { immediate: true },
  );
  // another model chosen: its own ports apply again
  watch(() => settings.robot, () => {
    settings.wiring = restoredWiring;
    restoredWiring = null;
  });
  // wiring saved before v0.3 named the attachment port `action`, which is the Action function
  if (settings.wiring && 'action' in settings.wiring) {
    const { action, ...rest } = settings.wiring;
    settings.wiring = { ...rest, actionMotor: action };
  }
  const robot = computed(() => ({ ...ROBOTS[settings.robot], ...(settings.wiring ?? {}), ...(settings.size[settings.robot] ?? {}) }));
  // robot-specific controller setup (e.g. Mi balancing on/off): on connect and on change
  const setupRobot = () => conn.run((n) => robot.value.setup?.(n));
  watch(() => settings.robot, () => conn.connected && setupRobot());

  const inputs = reactive({});
  const out = reactive({ left: 0, right: 0, source: null });
  // Something else (macro, block program) is driving: pause manual input.
  const lockedBy = ref(null);
  let lastSent = { left: null, right: null };
  let timer = null;

  function setInput(source, x, y) {
    inputs[source] = { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) };
  }

  function releaseAllInputs() {
    for (const s of Object.keys(inputs)) inputs[s] = { x: 0, y: 0 };
  }

  function strongestInput() {
    let best = { x: 0, y: 0, source: null };
    let bestMag = 0;
    for (const [source, v] of Object.entries(inputs)) {
      const mag = Math.hypot(v.x, v.y);
      if (mag > bestMag) {
        bestMag = mag;
        best = { ...v, source };
      }
    }
    return best;
  }

  /** Send left/right side powers (-100..100) to the robot's drive motors. */
  async function setTracks(left, right) {
    const n = conn.nxt;
    if (!n) return;
    const r = robot.value;
    out.left = left;
    out.right = right;
    lastSent = { left, right };
    events.emit('command', { type: 'drive', left, right });
    await Promise.all([n.setMotor(r.left, left * r.dirLeft), n.setMotor(r.right, right * r.dirRight)]);
  }

  function tick() {
    if (!conn.connected || lockedBy.value) return;
    const inp = strongestInput();
    const x = settings.invertTurn ? -inp.x : inp.x;
    let { left, right } = joystickToMotors(x, inp.y, robot.value, settings.deadzone);
    const k = settings.maxSpeed / 100;
    left = Math.round(left * k);
    right = Math.round(right * k);
    out.source = inp.source;
    if (left === lastSent.left && right === lastSent.right) {
      out.left = left;
      out.right = right;
      return;
    }
    setTracks(left, right).catch((e) => log.error(t('log.motorError', { msg: e.message })));
  }

  async function action(long = false) {
    const n = conn.nxt;
    if (!n) return;
    events.emit('command', { type: 'action', long });
    try {
      await robot.value.action(n, { long, robot: robot.value });
    } catch (e) {
      log.error(`Action: ${e.message}`);
    }
  }

  /** Emergency stop: everything off, all sources released. */
  async function stopAll() {
    releaseAllInputs();
    events.emit('stop');
    lastSent = { left: 0, right: 0 };
    out.left = out.right = 0;
    await conn.run((n) => n.stopAllMotors());
  }

  /** Take exclusive control (e.g. macro playback). Returns release(). */
  function lock(owner) {
    lockedBy.value = owner;
    return () => {
      if (lockedBy.value === owner) lockedBy.value = null;
      lastSent = { left: null, right: null };
    };
  }

  conn.onConnected(() => {
    if (!conn.can('motors')) return;
    setupRobot();
    lastSent = { left: null, right: null };
    clearInterval(timer);
    timer = setInterval(tick, TICK_MS);
  });
  conn.onDisconnected(() => {
    clearInterval(timer);
    timer = null;
    releaseAllInputs();
    lockedBy.value = null;
  });

  return {
    settings, robot, inputs, out, lockedBy,
    setInput, releaseAllInputs, setTracks, action, stopAll, lock,
    onCommand: (fn) => events.on('command', fn),
    onStop: (fn) => events.on('stop', fn),
  };
});
