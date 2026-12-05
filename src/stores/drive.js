// Driving: input sources → motor commands.
// Any input source (joystick, keyboard, gamepad, tilt, or a new one) calls
// setInput(source, x, y); the strongest deflection wins. Subscribers to
// onCommand() see every motor/action command (used by the macro recorder).
import { defineStore } from 'pinia';
import { reactive, computed, ref, markRaw, watch } from 'vue';
import { ROBOTS, robotsFor } from '../lib/robots.js';
import { joystickToMotors, joystickToCar, tracksToCar } from '../lib/drive.js';
import { Emitter } from '../lib/emitter.js';
import { persistedReactive } from '../composables/persisted.js';
import { useConnectionStore } from './connection.js';
import { useLogStore } from './log.js';
import { t } from '../i18n/index.js';

const TICK_MS = 50;
const STEER_POWER = 70; // steering motor speed when turning the wheels
const CAL_POWER = 35; // ... when looking for the end stops
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    // a car: the stick to the side drives forward while steering (not for the LEGO remote,
    // which has its own throttle)
    carSideDrive: true,
    // on-screen driving: one joystick, or two (left: throttle up / down, right: steering)
    sticks: 'one',
    // swap sides: two sticks — throttle on the right, steering on the left; the fullscreen remote
    // in landscape with one stick — the stick on the right, the buttons on the left
    sticksSwap: false,
    // motor wiring found by the connection wizard; overrides the model's ports
    wiring: null, // { left, right, actionMotor, dirLeft, dirRight, steerMotor?, dirSteer? }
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
  // a car: the drive motors turn together and a steering motor turns the front wheels
  const isCar = computed(() => robot.value.steerMotor != null);
  // steering of a car: range = motor degrees each side of the centre (found by calibration),
  // target = where the steering motor was last sent (degrees from the centre)
  const steering = reactive({ range: null, calibrating: false, target: null });
  // robot-specific controller setup (e.g. Mi balancing on/off): on connect and on change
  const setupRobot = async () => {
    await conn.run((n) => robot.value.setup?.(n));
    if (isCar.value) await calibrateSteering();
  };
  watch(() => settings.robot, () => conn.connected && setupRobot());
  // the wizard moved the steering motor: find its end stops again
  watch(() => [robot.value.steerMotor, robot.value.dirSteer], (now, old) => {
    if (conn.connected && isCar.value && (now[0] !== old[0] || now[1] !== old[1])) calibrateSteering();
  });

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

  /** Send left/right side powers (-100..100) to the robot's drive motors (a car steers instead). */
  async function setTracks(left, right) {
    const n = conn.nxt;
    if (!n) return;
    const r = robot.value;
    lastSent = { left, right };
    events.emit('command', { type: 'drive', left, right });
    if (isCar.value) {
      const c = tracksToCar(left, right);
      return setCar(c.speed, c.steer);
    }
    out.left = left;
    out.right = right;
    await Promise.all([n.setMotor(r.left, left * r.dirLeft), n.setMotor(r.right, right * r.dirRight)]);
  }

  /** A car: speed of the drive motors and steering, each −100..100 (steering > 0 = right). */
  async function setCar(speed, steer) {
    const n = conn.nxt;
    if (!n) return;
    const r = robot.value;
    out.left = speed;
    out.right = steer;
    await Promise.all([
      n.setMotor(r.left, speed * r.dirLeft),
      r.right !== r.left && n.setMotor(r.right, speed * r.dirRight),
      steerTo(steer),
    ]);
  }

  /** Turn the front wheels to `pct` of the full lock (−100..100). */
  async function steerTo(pct) {
    const n = conn.nxt;
    const r = robot.value;
    if (!n || steering.calibrating) return;
    const range = steering.range ?? r.steerRange;
    const target = Math.round((Math.max(-100, Math.min(100, pct)) / 100) * range) * r.dirSteer;
    if (steering.target != null && Math.abs(target - steering.target) < 3) return;
    steering.target = target;
    const pos = (await n.getOutputState(r.steerMotor)).rotationCount;
    if (steering.target !== target) return; // a newer command came while reading the position
    const d = target - pos;
    if (Math.abs(d) < 3) return;
    // hold: the wheels push the steering back while driving
    await n.setMotor(r.steerMotor, Math.sign(d) * STEER_POWER, Math.abs(Math.round(d)), { hold: true });
  }

  /**
   * Find the steering end stops: turn slowly each way until the motor stalls, then put the
   * wheels in the middle and call that position 0. Without end stops (a motor that turns
   * freely) the start position is the centre and the robot's steerRange is used.
   */
  async function calibrateSteering() {
    const n = conn.nxt;
    const r = robot.value;
    if (!n || !isCar.value || !conn.can('tacho') || steering.calibrating) return;
    steering.calibrating = true;
    steering.target = null;
    const release = lock(t('drive.calibrating'));
    const m = r.steerMotor;
    const pos = async () => (await n.getOutputState(m)).rotationCount;
    const toEnd = async (dir) => {
      await n.setMotor(m, dir * CAL_POWER);
      const t0 = performance.now();
      let last = await pos();
      let still = 0;
      while (performance.now() - t0 < 3000 && conn.nxt === n) {
        await sleep(80);
        const p = await pos();
        still = Math.abs(p - last) < 2 ? still + 1 : 0;
        last = p;
        if (still >= 3 && performance.now() - t0 > 300) break;
      }
      await n.setMotor(m, 0);
      return { p: last, end: still >= 3 };
    };
    try {
      const start = await pos();
      const a = await toEnd(1);
      const b = await toEnd(-1);
      const found = a.end && b.end && Math.abs(a.p - b.p) > 20;
      const centre = found ? (a.p + b.p) / 2 : start;
      steering.range = found ? Math.round((Math.abs(a.p - b.p) / 2) * 0.9) : r.steerRange;
      const d = Math.round(centre - (await pos()));
      if (Math.abs(d) > 2) {
        await n.setMotor(m, Math.sign(d) * CAL_POWER, Math.abs(d), { hold: true });
        const deadline = performance.now() + 3000;
        await sleep(60);
        while (performance.now() < deadline && (await n.getOutputState(m)).runState) await sleep(40);
      }
      await n.resetMotorPosition(m, false);
      log.info(found ? t('log.steerCalibrated', { deg: steering.range }) : t('log.steerNoEnds'));
    } catch (e) {
      log.error(t('log.motorError', { msg: e.message }));
    } finally {
      steering.calibrating = false;
      release();
    }
  }

  function tick() {
    if (!conn.connected || lockedBy.value) return;
    const inp = strongestInput();
    const x = settings.invertTurn ? -inp.x : inp.x;
    const k = settings.maxSpeed / 100;
    out.source = inp.source;
    if (isCar.value) {
      const c = joystickToCar(x, inp.y, settings.deadzone, {
        sideDrive: settings.carSideDrive && inp.source !== 'legoRemote' && inp.source !== 'twinStick',
        independent: inp.source === 'twinStick',
      });
      const speed = Math.round(c.speed * k);
      if (speed === lastSent.left && c.steer === lastSent.right) return;
      lastSent = { left: speed, right: c.steer };
      setCar(speed, c.steer).catch((e) => log.error(t('log.motorError', { msg: e.message })));
      return;
    }
    let { left, right } = joystickToMotors(x, inp.y, robot.value, settings.deadzone);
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
    steering.target = null; // the steering motor is off too: send it again next time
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
    steering.range = null;
    steering.target = null;
    steering.calibrating = false;
  });

  return {
    settings, robot, inputs, out, lockedBy, isCar, steering,
    setInput, releaseAllInputs, setTracks, setCar, steerTo, calibrateSteering, action, stopAll, lock,
    onCommand: (fn) => events.on('command', fn),
    onStop: (fn) => events.on('stop', fn),
  };
});
