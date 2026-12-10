// Runs compiled block programs. The `api` object below is everything a
// program can do; blocks.js compiles each block into a call on it.
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { persistedRef, persistedReactive } from '../composables/persisted.js';
import { noteToHz } from '../lib/music.js';
import { tracksToCar } from '../lib/drive.js';
import { t, speechLang } from '../i18n/index.js';
import { useConnectionStore } from './connection.js';
import { useDriveStore } from './drive.js';
import { useSensorsStore } from './sensors.js';
import { useKitStore } from './kit.js';
import { useMailboxStore } from './mailbox.js';
import { useFilesStore } from './files.js';
import { useLogStore } from './log.js';
import { useMatchStore } from './match.js';
import { irButtonsOf } from '@/lib/irbeacon.js';

class StopError extends Error {}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, lo = -100, hi = 100) => Math.max(lo, Math.min(hi, Number(v) || 0));
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

export const useProgramStore = defineStore('program', () => {
  const conn = useConnectionStore();
  const drive = useDriveStore();
  const sensors = useSensorsStore();
  const kit = useKitStore();
  const mailbox = useMailboxStore();
  const files = useFilesStore();
  const log = useLogStore();

  const running = ref(false);
  const output = ref([]); // { t, text, kind: 'print' | 'say' | 'error' | 'info' }
  // editor: 'blocks' (Blockly), 'icons' (Blockly with emoji instead of words), 'tiles' (TileEditor)
  const settings = persistedReactive('program', { stepDelay: 0, speak: true, editor: 'blocks' });
  if ('icons' in settings) {
    // up to v1.0 a boolean: the emoji blocks
    if (settings.icons) settings.editor = 'icons';
    delete settings.icons;
  }
  // projects: { [name]: blocklyJson }, current: name
  const projects = persistedRef('projects', {});
  const current = persistedRef('project.current', t('blocks.defaultProject'));

  let ctx = null;
  let highlighter = () => {};

  conn.onDisconnected(() => stop());
  drive.onStop(() => stop());

  function out(text, kind = 'print') {
    output.value.push({ t: new Date(), text: String(text), kind });
    if (output.value.length > 300) output.value.shift();
  }

  function createApi(c) {
    const check = () => {
      if (c.aborted) throw new StopError();
    };
    const nxt = () => conn.nxt;
    const wait = async (secs) => {
      const end = performance.now() + Math.max(0, Number(secs) || 0) * 1000;
      while (performance.now() < end) {
        check();
        await sleep(Math.min(50, end - performance.now()));
      }
      check();
    };
    /** The whole reading of a sensor in the mode of driver `id` (switching the port to it). */
    async function readSensor(port, id) {
      if (sensors.settings.ports[port] !== id) {
        await sensors.configure(port, id);
        await sleep(id === 'ultrasonic' ? 300 : 120);
      }
      check();
      const v = await sensors.read(port).catch(() => null);
      check();
      return v;
    }
    const ensureSensor = async (port, id) => (await readSensor(port, id))?.value ?? null;
    let steps = 0;

    /** Wait until a motor has finished turning by degrees (or `ms` passed). */
    async function waitMotor(port, ms) {
      const deadline = performance.now() + ms;
      await sleep(60);
      while (performance.now() < deadline) {
        check();
        if (!(await nxt().getOutputState(port)).runState) return;
        await sleep(40);
      }
    }

    /** Turn the wheels by `deg` degrees with the given side powers (signs give the direction). */
    async function wheelDegrees(left, right, deg) {
      check();
      const n = nxt();
      if (!n || !deg || (!left && !right)) return;
      if (deg < 0) [left, right, deg] = [-left, -right, -deg];
      if (!conn.can('tacho')) {
        await drive.setTracks(left, right);
        await wait((deg / 360) * (60 / Math.max(10, Math.abs(left || right))));
        await drive.setTracks(0, 0);
        return;
      }
      const r = drive.robot;
      if (drive.isCar) {
        // a car: turn the front wheels first, then both drive motors the same way
        const c = tracksToCar(left, right);
        await drive.steerTo(c.steer);
        if (n.carDrive) await wait(0.4); // the hub turns the wheels itself and doesn't say when it's done
        else await waitMotor(r.steerMotor, 1500);
        left = right = c.speed;
      }
      await Promise.all([
        n.setMotor(r.left, left * r.dirLeft, Math.round(deg)),
        r.right !== r.left && n.setMotor(r.right, right * r.dirRight, Math.round(deg)),
      ]);
      const deadline = performance.now() + 3000 + deg * 25;
      await sleep(60);
      try {
        while (performance.now() < deadline) {
          check();
          const [a, b] = await Promise.all([n.getOutputState(r.left), n.getOutputState(r.right)]);
          if (!a.runState && !b.runState) break;
          await sleep(40);
        }
      } finally {
        await drive.setTracks(0, 0).catch(() => {});
      }
    }

    return {
      hat: (fn) => c.hats.push(fn),
      async step(id) {
        check();
        highlighter(id);
        if (settings.stepDelay > 0) await sleep(settings.stepDelay);
        else if (++steps % 50 === 0) await sleep(0); // keep the UI responsive
        check();
      },
      async tick(ms = 0) {
        check();
        await sleep(ms);
        check();
      },

      // movement
      async tracks(l, r) {
        check();
        await drive.setTracks(clamp(l), clamp(r));
      },
      // steering −100..100 as in the LEGO apps: the inner wheel slows down, stops at ±50, turns back at ±100
      steer(steering, speed) {
        const s = Math.max(-100, Math.min(100, Number(steering) || 0));
        const inner = speed * (1 - Math.abs(s) / 50);
        return this.tracks(s >= 0 ? speed : inner, s <= 0 ? speed : inner);
      },
      drive(speed) {
        return this.tracks(speed, speed);
      },
      async driveFor(speed, secs) {
        await this.tracks(speed, speed);
        await wait(secs);
        await this.tracks(0, 0);
      },
      async turnFor(speed, secs) {
        await this.tracks(speed, -speed);
        await wait(secs);
        await this.tracks(0, 0);
      },
      // by distance / angle: the wheel motors turn by degrees where the model has
      // rotation sensors; elsewhere the time is estimated (1 wheel turn ≈ 1 s at 60 %)
      async driveRot(speed, rot) {
        await wheelDegrees(clamp(speed), clamp(speed), (Number(rot) || 0) * 360);
      },
      async turnDeg(speed, angle) {
        const r = drive.robot;
        // a tank turns on the spot (each wheel on a circle as wide as the axle); a car drives
        // a quarter of its smallest circle with full lock
        const track = drive.isCar ? 2 * (r.turnRadius || 40) : r.axle || 11.5;
        const wheelDeg = ((Number(angle) || 0) * track) / (r.wheel || 5.6);
        await wheelDegrees(clamp(speed), -clamp(speed), wheelDeg);
      },
      stop() {
        return this.tracks(0, 0);
      },
      async action(long) {
        check();
        await drive.action(long);
      },

      // motors
      async motor(port, power) {
        check();
        await nxt()?.setMotor(port, clamp(power));
      },
      async rotate(port, deg, power) {
        check();
        const n = nxt();
        if (!n) return;
        deg = Number(deg) || 0;
        if (!deg) return;
        await n.setMotor(port, Math.abs(clamp(power)) * Math.sign(deg), Math.abs(deg));
        const deadline = performance.now() + 2000 + Math.abs(deg) * 20;
        await sleep(60);
        while (performance.now() < deadline) {
          check();
          const s = await n.getOutputState(port);
          if (!s.runState) break;
          await sleep(40);
        }
      },
      async resetMotor(port) {
        check();
        await nxt()?.resetMotorPosition(port, false);
      },
      async motorDegrees(port) {
        check();
        const s = await nxt()?.getOutputState(port);
        return s ? s.rotationCount : 0;
      },

      // sensors
      touch: async (port) => (await ensureSensor(port, 'touch')) === 1,
      distance: async (port) => (await ensureSensor(port, 'ultrasonic')) ?? 255,
      light: async (port, mode) => (await ensureSensor(port, mode)) ?? 0,
      // dark line under the light sensor, using the calibration from the Sensors tab
      onLine: async (port) => ((await ensureSensor(port, 'lightActive')) ?? 100) < kit.lightThreshold,
      gyro: async (port) => (await ensureSensor(port, 'gyro')) ?? 0,
      infrared: async (port) => (await ensureSensor(port, 'infrared')) ?? 100,
      // the EV3 IR beacon: direction −25..25 / distance 0..100 on a channel (not seen: 0 / 100)
      async beacon(port, ch, what) {
        const c = (await readSensor(port, 'irBeacon'))?.channels?.[ch - 1];
        if (!c?.seen) return what === 'heading' ? 0 : 100;
        return what === 'heading' ? c.heading : c.distance;
      },
      beaconSeen: async (port, ch) => !!(await readSensor(port, 'irBeacon'))?.channels?.[ch - 1]?.seen,
      irButton: async (port, ch, button) => irButtonsOf((await readSensor(port, 'irRemote'))?.codes?.[ch - 1] ?? 0).includes(button),
      soundLevel: async (port) => (await ensureSensor(port, 'soundDb')) ?? 0,
      color: async (port) => (await ensureSensor(port, 'colorFull')) ?? 0,
      async battery() {
        check();
        const mv = await nxt()?.getBatteryMv();
        return mv ? Math.round(mv / 10) / 100 : 0;
      },
      timer: () => Math.round((performance.now() - c.timerStart) / 10) / 100,
      resetTimer: () => (c.timerStart = performance.now()),

      // control
      wait,

      // sound
      async tone(hz, ms) {
        check();
        await nxt()?.playTone(clamp(hz, 200, 14000), clamp(ms, 1, 10000));
        await wait(ms / 1000);
      },
      note(name, ms) {
        return this.tone(noteToHz(name), ms);
      },
      async playSound(n) {
        check();
        await nxt()?.playSound(clamp(n, 1, nxt()?.soundCount ?? 1));
        await wait(0.3);
      },
      async soundFile(name) {
        check();
        await files.playSound(name);
      },

      // talk
      async say(text) {
        check();
        out(text, 'say');
        if (!settings.speak || !('speechSynthesis' in window)) return;
        const u = new SpeechSynthesisUtterance(String(text));
        u.lang = speechLang();
        const done = new Promise((r) => {
          u.onend = r;
          u.onerror = r;
          setTimeout(r, 10000);
        });
        speechSynthesis.speak(u);
        await done;
        check();
      },
      print: (text) => out(text, 'print'),
      async mailSend(box, text) {
        check();
        await mailbox.send(box, text);
      },
      async mailRead(box) {
        check();
        return (await mailbox.readOnce(box)) ?? '';
      },
    };
  }

  /**
   * code: output of compile(); highlight(blockId|null) marks the running block.
   * python: output of compilePython() — on models with 'hubPrograms' the program
   * is uploaded and runs on the brick (the simulator still runs `code` here).
   */
  async function run(code, highlight = () => {}, { python } = {}) {
    if (running.value) return;
    // competition: "the robot moves only during the round"
    if (useMatchStore().blocked) return out(t('match.waitStart'), 'info');
    const n = conn.nxt;
    if (n && python && conn.can('hubPrograms') && !n.runsBlocksLocally) return runOnHub(n, python);
    highlighter = highlight;
    const c = { aborted: false, hats: [], timerStart: performance.now() };
    ctx = c;
    running.value = true;
    output.value = [];
    if (!conn.connected) out(t('program.noConnection'), 'info');
    const release = drive.lock(t('program.owner'));
    try {
      // simulated hub: upload as to a real one (checks the protocol), then run here
      if (n && python && conn.can('hubPrograms')) await n.runPython(python.code);
      const api = createApi(c);
      await new AsyncFunction('api', code)(api);
      if (!c.hats.length) out(t('program.noStart'), 'info');
      await Promise.all(c.hats.map((h) => h()));
      if (!c.aborted) out(t('program.finished'), 'info');
    } catch (e) {
      if (e instanceof StopError) out(t('program.stopped'), 'info');
      else {
        out(t('program.error', { msg: e.message }), 'error');
        log.error(t('program.logError', { msg: e.message }));
      }
    } finally {
      c.aborted = true;
      if (conn.can('motors') || conn.nxt?.runsBlocksLocally) await drive.setTracks(0, 0).catch(() => {});
      await conn.run((n) => n.stopAllMotors());
      drive.steering.target = null; // a car's wheels go back to the middle with the next drive tick
      release();
      highlighter(null);
      running.value = false;
      ctx = null;
    }
  }

  /** Upload the MicroPython program, start it on the hub and show its print() output. */
  async function runOnHub(n, python) {
    const c = { aborted: false };
    ctx = c;
    running.value = true;
    output.value = [];
    highlighter = () => {};
    if (!python.starts) {
      out(t('program.noStart'), 'info');
      running.value = false;
      ctx = null;
      return;
    }
    n.onconsole = (text) => text.split(/\r?\n/).filter(Boolean).forEach((line) => out(line, 'print'));
    try {
      out(t('program.uploading'), 'info');
      await n.runPython(python.code);
      out(t('program.onHub'), 'info');
      await n.waitProgramEnd(c);
      if (c.aborted) {
        await n.stopHubProgram().catch(() => {});
        out(t('program.stopped'), 'info');
      } else out(t('program.finished'), 'info');
    } catch (e) {
      out(t('program.error', { msg: e.message }), 'error');
      log.error(t('program.logError', { msg: e.message }));
    } finally {
      n.onconsole = null;
      running.value = false;
      ctx = null;
    }
  }

  /** NXT: put a compiled program on the brick (it runs there without the phone); start it if asked. */
  async function uploadRxe(name, bytes, { start = false } = {}) {
    const n = conn.nxt;
    if (!n) throw new Error(t('toBrick.connect'));
    await n.stopProgram?.().catch(() => {});
    await n.deleteFile(name).catch(() => {}); // the brick refuses to overwrite a file
    await n.uploadFile(name, bytes);
    if (start) await n.startProgram(name);
  }

  function stop() {
    if (ctx) ctx.aborted = true;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }

  return { running, output, settings, projects, current, run, stop, uploadRxe };
});
