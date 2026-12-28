// Driving: input sources → motor commands.
// Any input source (joystick, keyboard, gamepad, tilt, or a new one) calls
// setInput(source, x, y); the strongest deflection wins. Subscribers to
// onCommand() see every motor/action command (used by the macro recorder).
import { slotStore, slotKey } from './robotSlot.js';
import { reactive, computed, ref, markRaw, watch } from 'vue';
import { ROBOTS, robotsFor } from '../lib/robots.js';
import { joystickToMotors, joystickToCar, tracksToCar, mecanumMix } from '../lib/drive.js';
import { defaultTrackActions, DUPLO_SOUND_ACTIONS, PAUSE_MS, SLOW_K, NXT_TO_LEGO } from '../lib/trackActions.js';
import { beep } from '../lib/robots.js';
import { useSensorsStore } from './sensors.js';
import { Emitter } from '../lib/emitter.js';
import { persistedReactive } from '../composables/persisted.js';
import { useConnectionStore } from './connection.js';
import { useLogStore } from './log.js';
import { t } from '../i18n/index.js';
import { haptic } from '@/lib/haptics.js';

const TICK_MS = 50;
const STEER_POWER = 70; // steering motor speed when turning the wheels
const CAL_POWER = 35; // ... when looking for the end stops
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// one per robot (stores/robotSlot.js)
export const useDriveStore = slotStore('drive', (slot) => () => {
  const conn = useConnectionStore(slot);
  const log = useLogStore();
  const events = markRaw(new Emitter());

  const settings = persistedReactive(slotKey('drive', slot), {
    robot: 'shooterbot',
    deadzone: 0.15,
    maxSpeed: 100,
    invertTurn: false,
    keyboard: true,
    gamepad: true,
    gamepadMap: null, // { action: button index | null } over lib/gamepadMap.js DEFAULT_PAD_MAP
    gamepadStick: 'left', // the stick that drives: left | right
    tilt: false,
    tiltSensitivity: 1,
    // a car: the stick to the side drives forward while steering (not for the LEGO remote,
    // which has its own throttle)
    carSideDrive: true,
    // DUPLO train: react to the colored action bricks on the track (stop, reverse, horn, refill, lights)
    trainBricks: true,
    trackActions: {}, // robot id → { LEGO color number: action }, when the user changed them
    // on-screen driving: one joystick, or two (left: throttle up / down, right: steering)
    sticks: 'one',
    // swap sides: two sticks — throttle on the right, steering on the left; the fullscreen remote
    // in landscape with one stick — the stick on the right, the buttons on the left
    sticksSwap: false,
    // motor wiring found by the connection wizard; overrides the model's ports
    wiring: null, // { left, right, actionMotor, dirLeft, dirRight, steerMotor?, dirSteer? }
    // smooth start: the speed grows over ~0.8 s instead of at once (always on with turbo)
    smooth: false,
    // Technic Hub gyro: hold the heading while the stick points straight (imu)
    gyroStraight: false,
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
      // at start-up the current robot and wiring are the newest; byModel holds them as they were when the model was left
      const saved = old ? settings.byModel[id] : null;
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
  // mecanum wheels: four motors (front pair = left/right, rear pair = leftRear/rightRear), drives sideways too
  const isMecanum = computed(() => robot.value.leftRear != null && robot.value.rightRear != null && !isCar.value);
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

  // turbo (held on the Drive tab): full speed whatever maxSpeed says, with a smooth start
  const turbo = ref(false);
  // gyro assist (Technic Hub's tilt sensor): which way the heading turns for a right turn is
  // learned from the driver's own turns (sign), so it works however the hub is mounted
  const gyro = reactive({ sign: null, rollover: false, hold: null, holding: false });
  let gyroLearn = 0;
  let lastYaw = null;
  let ramped = { a: 0, b: 0 };
  const RAMP = 6; // power per tick while speeding up

  const inputs = reactive({});
  const out = reactive({ left: 0, right: 0, source: null });
  // Something else (macro, block program) is driving: pause manual input.
  // several can hold it at once (a program and the competition timer): the newest one is shown
  const lockedBy = ref(null);
  let locks = [];
  let lastSent = { left: null, right: null };
  let timer = null;

  const clamp1 = (v) => Math.max(-1, Math.min(1, Number(v) || 0));
  /** x: turn, y: forward, side: sideways (only mecanum robots use it; > 0 = to the right). */
  function setInput(source, x, y, side = 0) {
    inputs[source] = { x: clamp1(x), y: clamp1(y), ...(side ? { side: clamp1(side) } : {}) };
  }

  function releaseAllInputs() {
    for (const s of Object.keys(inputs)) inputs[s] = { x: 0, y: 0 };
  }

  /** Mecanum: the inputs add up (the stick moves, the turn buttons turn at the same time). */
  function summedInput() {
    let x = 0, y = 0, side = 0, source = null, big = 0;
    for (const [s, v] of Object.entries(inputs)) {
      x += v.x;
      y += v.y;
      side += v.side ?? 0;
      const m = Math.hypot(v.x, v.y, v.side ?? 0);
      if (m > big) [big, source] = [m, s];
    }
    return { x: clamp1(x), y: clamp1(y), side: clamp1(side), source };
  }

  function strongestInput() {
    let best = { x: 0, y: 0, source: null };
    let bestMag = 0;
    for (const [source, v] of Object.entries(inputs)) {
      const mag = Math.hypot(v.x, v.y, v.side ?? 0);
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
    if (isMecanum.value) return setWheels({ fl: left, fr: right, rl: left, rr: right });
    out.left = left;
    out.right = right;
    await Promise.all([
      n.setMotor(r.left, left * r.dirLeft),
      // one motor for both sides (a train, a one-motor WeDo): send it once
      r.right !== r.left && n.setMotor(r.right, right * r.dirRight),
    ]);
  }

  /** Mecanum: the four wheels' powers (−100..100); the rear motors turn like the front one of their side. */
  async function setWheels({ fl, fr, rl, rr }) {
    const n = conn.nxt;
    if (!n) return;
    const r = robot.value;
    out.left = fl;
    out.right = fr;
    out.wheels = { fl, fr, rl, rr };
    await Promise.all([
      n.setMotor(r.left, fl * r.dirLeft),
      n.setMotor(r.right, fr * r.dirRight),
      n.setMotor(r.leftRear, rl * r.dirLeft),
      n.setMotor(r.rightRear, rr * r.dirRight),
    ]);
  }

  /** The drive motors with powers for a tank-like command: [{ port, power }] (direction applied). */
  function wheelList(left, right) {
    const r = robot.value;
    const list = [{ port: r.left, power: left * r.dirLeft }];
    if (r.right !== r.left) list.push({ port: r.right, power: right * r.dirRight });
    if (isMecanum.value) list.push({ port: r.leftRear, power: left * r.dirLeft }, { port: r.rightRear, power: right * r.dirRight });
    return list;
  }

  // a hub that drives the car itself knows its own motor wiring: only a flip by the user counts
  const hubDriveSign = () => robot.value.dirLeft * ROBOTS[settings.robot].dirLeft;

  /** A car: speed of the drive motors and steering, each −100..100 (steering > 0 = right). */
  async function setCar(speed, steer) {
    const n = conn.nxt;
    if (!n) return;
    const r = robot.value;
    out.left = speed;
    out.right = steer;
    // a hub that drives the car itself (Technic Move Hub): speed and steering in one command
    if (n.carDrive) return n.carDrive(speed * hubDriveSign(), steer * r.dirSteer);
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
    if (n.carDrive) return n.carDrive(out.left * hubDriveSign(), pct * r.dirSteer);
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
  let calToken = null;
  async function calibrateSteering() {
    const n = conn.nxt;
    const r = robot.value;
    if (!n || !isCar.value || !conn.can('tacho') || steering.calibrating) return;
    steering.calibrating = true;
    steering.target = null;
    // Stop, a disconnect or a new calibration ends this one
    const token = {};
    calToken = token;
    const going = () => calToken === token && conn.nxt === n;
    const release = lock(t('drive.calibrating'));
    // a hub that finds the end stops itself (Technic Move Hub)
    if (n.calibrateCar) {
      try {
        await n.calibrateCar();
        if (going()) log.info(t('log.steerCalibratedHub'));
      } catch (e) {
        log.error(t('log.motorError', { msg: e.message }));
      } finally {
        if (calToken === token || calToken === null) {
          calToken = null;
          steering.calibrating = false;
        }
        release();
      }
      return;
    }
    const m = r.steerMotor;
    const pos = async () => (await n.getOutputState(m)).rotationCount;
    const toEnd = async (dir) => {
      await n.setMotor(m, dir * CAL_POWER);
      const t0 = performance.now();
      let last = await pos();
      let still = 0;
      while (performance.now() - t0 < 3000 && going()) {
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
      if (!going()) return;
      const b = await toEnd(-1);
      if (!going()) return;
      const found = a.end && b.end && Math.abs(a.p - b.p) > 20;
      const centre = found ? (a.p + b.p) / 2 : start;
      steering.range = found ? Math.round((Math.abs(a.p - b.p) / 2) * 0.9) : r.steerRange;
      const d = Math.round(centre - (await pos()));
      if (Math.abs(d) > 2) {
        await n.setMotor(m, Math.sign(d) * CAL_POWER, Math.abs(d), { hold: true });
        const deadline = performance.now() + 3000;
        await sleep(60);
        while (going() && performance.now() < deadline && (await n.getOutputState(m)).runState) await sleep(40);
      }
      await n.resetMotorPosition(m, false);
      log.info(found ? t('log.steerCalibrated', { deg: steering.range }) : t('log.steerNoEnds'));
    } catch (e) {
      log.error(t('log.motorError', { msg: e.message }));
    } finally {
      // (unless a newer calibration has started meanwhile: it's the one running now)
      if (calToken === token || calToken === null) {
        calToken = null;
        steering.calibrating = false;
      }
      release();
    }
  }

  const wrap = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
  // speeding up step by step; slowing down and stopping at once
  const ramp = (target, cur) =>
    (settings.smooth || turbo.value) && Math.abs(target) > Math.abs(cur) && (cur === 0 || Math.sign(cur) === Math.sign(target))
      ? cur + Math.sign(target) * Math.min(RAMP, Math.abs(target - cur))
      : target;

  /** Gyro assist: learn the sign, warn on rollover, hold the heading. Returns the corrected x, or null to stop. */
  function gyroAssist(x, y) {
    const tilt = conn.can('imu') ? conn.nxt?.tilt : null;
    if (!tilt) return x;
    if (Math.abs(tilt.pitch) > 55 || Math.abs(tilt.roll) > 55) {
      if (!gyro.rollover) {
        gyro.rollover = true;
        log.info(t('drive.rollover'));
        stopAll();
        haptic('warn'); // after Stop's own buzz
      }
      return null;
    }
    if (gyro.rollover && Math.abs(tilt.pitch) < 30 && Math.abs(tilt.roll) < 30) gyro.rollover = false;
    const dz = settings.deadzone;
    const dyaw = lastYaw == null ? 0 : wrap(tilt.yaw - lastYaw);
    lastYaw = tilt.yaw;
    if (Math.abs(x) > 0.4 && Math.abs(dyaw) < 30) {
      gyroLearn += Math.sign(x) * dyaw;
      if (Math.abs(gyroLearn) > 30) gyro.sign = Math.sign(gyroLearn);
    }
    if (!settings.gyroStraight || !gyro.sign || Math.abs(x) >= dz || Math.abs(y) < dz) {
      gyro.hold = null;
      gyro.holding = false;
      return x;
    }
    gyro.hold ??= tilt.yaw;
    gyro.holding = true;
    const err = wrap(tilt.yaw - gyro.hold);
    // a small correction, so a wrongly learned sign can't spin the robot
    return Math.max(-0.35, Math.min(0.35, -err * gyro.sign * 0.03)) * Math.sign(y) || 0;
  }

  // ---- stuck: the drive motors get power but don't turn (a wall, a sofa): stop them.
  // Needs positions the hub pushes by itself (Powered Up, lwp3 positionOf): polling a brick
  // over Bluetooth every tick would be too slow.
  const stuck = ref(false);
  let stuckRef = null; // { t, pos, sign }: when the motors last moved
  const STUCK_POWER = 25; // below this a motor may just be too weak to start: not "stuck"
  const STUCK_MS = 900;
  const STUCK_DEG = 15;
  function checkStuck() {
    const n = conn.nxt;
    const r = robot.value;
    const power = isCar.value ? out.left : Math.abs(out.left) >= Math.abs(out.right) ? out.left : out.right;
    if (!n?.positionOf || Math.abs(power) < STUCK_POWER) return void (stuckRef = null);
    const pos = [n.positionOf(r.left), n.positionOf(r.right)];
    if (pos[0] == null && pos[1] == null) return;
    const now = performance.now();
    const moved = stuckRef && pos.some((p, i) => p != null && Math.abs(p - stuckRef.pos[i]) > STUCK_DEG);
    if (!stuckRef || moved || Math.sign(power) !== stuckRef.sign) {
      stuckRef = { t: now, pos, sign: Math.sign(power) };
      return;
    }
    if (now - stuckRef.t < STUCK_MS) return;
    stuckRef = null;
    stuck.value = true;
    log.info(t('drive.stuck'));
    stopAll();
    haptic('warn');
  }

  function tick() {
    if (!conn.connected || lockedBy.value) return;
    checkStuck();
    const inp = strongestInput();
    // after a stop (Stop button, stuck, a "stop" color) a held stick or a gamepad doesn't drive on
    // until every input has been let go once
    if (stopHeld) {
      if (inp.x || inp.y || inp.side) return;
      stopHeld = false;
    }
    if (stuck.value && (inp.x || inp.y || inp.side)) stuck.value = false; // driving again: the warning goes
    let x = settings.invertTurn ? -inp.x : inp.x;
    if (robot.value.train) x = 0; // a train only goes forward and back
    if (floorKind.value) {
      colorActions();
      if (stopHeld) return; // a "stop" color: this tick's input is from before it
      if (!inp.y) trainReversed = false; // a "reverse" color holds until the stick is let go
      else if (trainReversed) inp.y = -inp.y;
      if (performance.now() < trainPauseUntil) inp.y = x = 0; // standing at a "station", then on
      else {
        inp.y *= trainSpeedK;
        x *= trainSpeedK;
      }
    }
    const k = turbo.value ? 1 : settings.maxSpeed / 100;
    if (isMecanum.value) {
      const m = summedInput();
      out.source = m.source;
      const w = mecanumMix(settings.invertTurn ? -m.x : m.x, m.y, m.side, settings.deadzone);
      for (const key of Object.keys(w)) w[key] = Math.round(w[key] * k) || 0;
      const key = JSON.stringify(w);
      if (key === lastSent.wheels) return;
      lastSent = { left: w.fl, right: w.fr, wheels: key };
      setWheels(w).catch((e) => log.error(t('log.motorError', { msg: e.message })));
      return;
    }
    out.source = inp.source;
    x = gyroAssist(x, inp.y);
    if (x == null) return;
    if (isCar.value) {
      const c = joystickToCar(x, inp.y, settings.deadzone, {
        sideDrive: settings.carSideDrive && inp.source !== 'legoRemote' && inp.source !== 'twinStick',
        independent: inp.source === 'twinStick',
      });
      const speed = ramp(Math.round(c.speed * k), ramped.a);
      ramped = { a: speed, b: 0 };
      if (speed === lastSent.left && c.steer === lastSent.right) return;
      lastSent = { left: speed, right: c.steer };
      setCar(speed, c.steer).catch((e) => log.error(t('log.motorError', { msg: e.message })));
      return;
    }
    let { left, right } = joystickToMotors(x, inp.y, robot.value, settings.deadzone);
    left = ramp(Math.round(left * k), ramped.a);
    right = ramp(Math.round(right * k), ramped.b);
    ramped = { a: left, b: right };
    if (left === lastSent.left && right === lastSent.right) {
      out.left = left;
      out.right = right;
      return;
    }
    setTracks(left, right).catch((e) => log.error(t('log.motorError', { msg: e.message })));
  }

  // ---- DUPLO train: the colored action bricks on the track
  let trainReversed = false;
  const trainColor = ref(null); // what the train's color sensor sees now (LEGO color number), shown on the Drive tab
  let lastTrackColor = null;
  let trainLights = false;
  let trainPauseUntil = 0;
  let trainSpeedK = 1;
  const isDuplo = computed(() => conn.settings.model === 'duplotrain');
  // Where the color under the robot comes from: a train's own sensor ('lego': LEGO numbers 0–10,
  // pushed by the hub), or any robot's color sensor set up on the Sensors tab ('nxt': the
  // blocks' color numbers 1–7, polled; NXT, EV3, BOOST / Technic with 88007, Pybricks).
  const sensors = useSensorsStore(slot);
  const colorPort = computed(() => {
    if (robot.value.train || !conn.can('sensors')) return null;
    const p = sensors.settings.ports.indexOf('colorFull');
    return p < 0 ? null : p;
  });
  const floorKind = computed(() => (robot.value.train ? (robot.value.trackSensor === false ? null : 'lego') : colorPort.value != null ? 'nxt' : null));
  let floorValue = null;
  const floorWatchers = ref(0); // the color list is open: show the color even when standing
  /** Open the color list on the Drive tab: poll the sensor while it's shown. Returns the stop function. */
  function watchFloor() {
    floorWatchers.value++;
    return () => floorWatchers.value--;
  }
  conn.addPoller({
    id: 'floorColor',
    interval: () => 100,
    enabled: () =>
      floorKind.value === 'nxt' && settings.trainBricks && !lockedBy.value &&
      (floorWatchers.value > 0 || (driving() && Object.values(trackActions.value).some((a) => a && a !== 'none'))),
    async run() {
      const v = await sensors.read(colorPort.value);
      floorValue = NXT_TO_LEGO[v?.value] ?? null;
    },
  });
  /** The color → action map of the current train or robot: the user's, or the defaults (robots: none). */
  const trackActions = computed(() => settings.trackActions[settings.robot] ?? (robot.value.train ? defaultTrackActions(isDuplo.value) : {}));
  function setTrackAction(color, what) {
    settings.trackActions[settings.robot] = { ...trackActions.value, [color]: what };
  }
  function resetTrackActions() {
    delete settings.trackActions[settings.robot];
  }
  const trackActedAt = {};
  const TRACK_COOLDOWN_MS = 2000;
  function colorActions() {
    const n = conn.nxt;
    const color = floorKind.value === 'lego' ? n?.trackColor : floorValue;
    if (color === undefined || color === lastTrackColor) return;
    lastTrackColor = color;
    trainColor.value = color;
    if (!settings.trainBricks || !driving()) return; // only while driving over it
    const act = trackActions.value[color];
    const what = act && act !== 'none' ? act : null;
    // the sensor may flicker while crossing a brick (green, other, green): act once per brick,
    // or a second "reverse" would turn the train straight back
    const now = performance.now();
    if (what && now - (trackActedAt[what] ?? -1e9) < TRACK_COOLDOWN_MS) return;
    if (what) trackActedAt[what] = now;
    const duplo = isDuplo.value;
    const quiet = () => {};
    if (what === 'stop') {
      stopAll();
      if (duplo) n.playSound(1).catch(quiet); // brake
    } else if (what === 'pause') {
      trainPauseUntil = now + PAUSE_MS;
      if (duplo) n.playSound(1).catch(quiet);
    } else if (what === 'reverse') trainReversed = !trainReversed;
    else if (what === 'slow') trainSpeedK = SLOW_K;
    else if (what === 'fast') trainSpeedK = 1;
    else if (what === 'horn') Promise.resolve(duplo ? n.playSound(4) : beep(n)).catch(quiet);
    else if (what === 'lights') {
      trainLights = !trainLights;
      n.setLedColor(trainLights ? 10 : 0).catch(quiet);
    } else if (DUPLO_SOUND_ACTIONS[what] && duplo) n.playSound(DUPLO_SOUND_ACTIONS[what]).catch(quiet);
    if (what) events.emit('trackBrick', what);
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

  // a car's out.right is the steering: a parked car with turned wheels isn't driving
  const driving = () => !!(isCar.value ? out.left : out.left || out.right);
  let stopHeld = false;

  /** Emergency stop: everything off, all sources released. */
  async function stopAll() {
    if (conn.connected) haptic('stop');
    releaseAllInputs();
    stopHeld = true;
    calToken = null; // a steering calibration under way stops too
    trainPauseUntil = 0;
    trainSpeedK = 1;
    events.emit('stop');
    lastSent = { left: 0, right: 0 };
    ramped = { a: 0, b: 0 };
    out.left = out.right = 0;
    out.wheels = null;
    steering.target = null; // the steering motor is off too: send it again next time
    await conn.run((n) => n.stopAllMotors());
  }

  /** Take exclusive control (e.g. macro playback). Returns release(). */
  function lock(owner) {
    const lockToken = { owner };
    locks.push(lockToken);
    lockedBy.value = owner;
    return () => {
      if (!locks.includes(lockToken)) return; // a lock of an earlier connection, already gone
      locks = locks.filter((l) => l !== lockToken);
      lockedBy.value = locks.at(-1)?.owner ?? null;
      if (locks.length) return;
      lastSent = { left: null, right: null };
      // a stick pushed or "forward" said while locked (calibrating, a program) must not
      // start the robot by surprise seconds later
      releaseAllInputs();
    };
  }

  function onConnected() {
    if (!conn.can('motors')) return;
    setupRobot();
    lastSent = { left: null, right: null };
    clearInterval(timer);
    timer = setInterval(tick, TICK_MS);
  }
  conn.onConnected(onConnected);
  // a robot's store made after it connected (robots 2–4 are made when first needed)
  if (conn.connected) onConnected();
  conn.onDisconnected(() => {
    clearInterval(timer);
    timer = null;
    releaseAllInputs();
    lockedBy.value = null;
    locks = [];
    steering.range = null;
    steering.target = null;
    steering.calibrating = false;
    calToken = null;
    Object.assign(gyro, { sign: null, rollover: false, hold: null, holding: false });
    gyroLearn = 0;
    lastYaw = null;
    turbo.value = false;
    // nothing of the last ride carries over to the next connection
    out.left = out.right = 0;
    ramped = { a: 0, b: 0 };
    stuck.value = false;
    stuckRef = null;
    stopHeld = false;
    trainPauseUntil = 0;
    trainSpeedK = 1;
    trainReversed = false;
    trainLights = false;
    lastTrackColor = null;
    trainColor.value = null;
    floorValue = null;
  });

  return {
    settings, robot, inputs, out, lockedBy, isCar, isMecanum, steering, turbo, gyro, trainColor, stuck, floorKind, colorPort, watchFloor, trackActions, setTrackAction, resetTrackActions,
    setInput, releaseAllInputs, setTracks, setWheels, wheelList, steerTo, calibrateSteering, action, stopAll, lock,
    onCommand: (fn) => events.on('command', fn),
    onStop: (fn) => events.on('stop', fn),
  };
});
