// Runs compiled block programs. The `api` object below is everything a
// program can do; blocks.js compiles each block into a call on it.
import { pictureShapes, SCREEN } from '@/lib/lcd.js';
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
import { useControlsStore } from './controls.js';
import { useFleetStore } from './fleet.js';
import { irButtonsOf } from '@/lib/irbeacon.js';
import { isClip } from '@/lib/clip.js';
import { playVoice } from '@/lib/voicePlayer.js';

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
  const fleet = useFleetStore();

  const running = ref(false);
  const runningName = ref(null); // the project being run, if it was run by name (a remote button)
  const output = ref([]); // { t, text, kind: 'print' | 'say' | 'error' | 'info' }
  // editor: 'blocks' (Blockly), 'icons' (Blockly with emoji instead of words), 'tiles' (TileEditor)
  const settings = persistedReactive('program', { stepDelay: 0, speak: true, editor: 'blocks', runOn: 1 });
  if ('icons' in settings) {
    // up to v1.0 a boolean: the emoji blocks
    if (settings.icons) settings.editor = 'icons';
    delete settings.icons;
  }
  // projects: { [name]: blocklyJson }, current: name
  const projects = persistedRef('projects', {});
  let clip = null; // the recorded sound playing now (stop() silences it)
  const current = persistedRef('project.current', t('blocks.defaultProject'));

  let ctx = null;
  let highlighter = () => {};

  // robot 1's Stop or disconnect stops a program on the hub too (runOnHub); a program run here
  // listens to every robot it holds (holdRobot)
  conn.onDisconnected(() => ctx && !ctx.held && stop());
  drive.onStop(() => ctx && !ctx.held && stop());

  function out(text, kind = 'print') {
    output.value.push({ t: new Date(), text: String(text), kind });
    if (output.value.length > 300) output.value.shift();
  }

  /**
   * Everything a program can do, for robot `slot` (stores/fleet.js). A program runs on one robot
   * or on several at once (a copy each); the block "with robot N" gives the blocks inside the
   * api of robot N (withRobot). Each robot used is held (drive.lock) until the program ends.
   */
  function createApi(c, slot = 1) {
    if (c.apis.has(slot)) return c.apis.get(slot);
    holdRobot(c, slot);
    const conn = useConnectionStore(slot);
    const drive = useDriveStore(slot);
    const sensors = useSensorsStore(slot);
    const kit = useKitStore(slot);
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
      const list = drive.isCar ? [{ port: r.left, power: left * r.dirLeft }, ...(r.right !== r.left ? [{ port: r.right, power: right * r.dirRight }] : [])] : drive.wheelList(left, right);
      await runWheels(n, list, deg);
    }

    /** The wheel motors by `deg` degrees each ([{ port, power }]), waiting until all have stopped. */
    async function runWheels(n, list, deg) {
      await Promise.all(list.map((w) => n.setMotor(w.port, w.power, Math.round(deg))));
      const deadline = performance.now() + 3000 + deg * 25;
      await sleep(60);
      try {
        while (performance.now() < deadline) {
          check();
          const states = await Promise.all(list.map((w) => n.getOutputState(w.port)));
          if (states.every((s) => !s.runState)) break;
          await sleep(40);
        }
      } finally {
        await drive.setTracks(0, 0).catch(() => {});
      }
    }

    const api = {
      hat: (fn) => c.hats.push(fn),
      /** The blocks inside "with robot N": `fn(api of robot N)`. */
      async withRobot(n, fn) {
        check();
        if (!fleet.settings.robots.includes(n)) throw new Error(t('fleet.noRobot', { n }));
        await fn(createApi(c, n));
      },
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
        const n = nxt();
        if (n?.turnBy && !drive.isCar) {
          // a ball keeps its own heading: the exact angle, not a time estimate
          check();
          const deg = (Number(angle) || 0) * Math.sign(clamp(speed));
          if (deg) await n.turnBy(deg);
          return;
        }
        // a tank turns on the spot (each wheel on a circle as wide as the axle); a car drives
        // a quarter of its smallest circle with full lock
        const track = drive.isCar ? 2 * (r.turnRadius || 40) : r.axle || 11.5;
        const wheelDeg = ((Number(angle) || 0) * track) / (r.wheel || 5.6);
        await wheelDegrees(clamp(speed), -clamp(speed), wheelDeg);
      },
      stop() {
        return this.tracks(0, 0);
      },
      // mecanum wheels: sideways (dir 1 = right, −1 = left) for `secs` seconds, or by wheel turns
      async strafe(dir, speed, secs) {
        check();
        if (!drive.isMecanum) throw new Error(t('program.noMecanum'));
        const p = clamp(speed) * (Number(dir) < 0 ? -1 : 1);
        await drive.setWheels({ fl: p, fr: -p, rl: -p, rr: p });
        await wait(secs);
        await drive.setWheels({ fl: 0, fr: 0, rl: 0, rr: 0 });
      },
      async strafeRot(dir, speed, rot) {
        check();
        if (!drive.isMecanum) throw new Error(t('program.noMecanum'));
        const n = nxt();
        if (!conn.can('tacho')) return this.strafe(dir, speed, (Math.abs(Number(rot) || 0) * 60) / Math.max(10, Math.abs(clamp(speed))));
        const r = drive.robot;
        const p = Math.abs(clamp(speed)) * (Number(dir) < 0 ? -1 : 1);
        await runWheels(n, [
          { port: r.left, power: p * r.dirLeft }, { port: r.right, power: -p * r.dirRight },
          { port: r.leftRear, power: -p * r.dirLeft }, { port: r.rightRear, power: p * r.dirRight },
        ], Math.abs(Number(rot) || 0) * 360);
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
      /** Turn a motor until it stops moving (an end stop, a closed claw), at most 10 s. */
      async untilStalled(port, power) {
        check();
        const n = nxt();
        if (!n) return;
        await n.setMotor(port, clamp(Number(power) || 30));
        const deadline = performance.now() + 10000;
        let last = null;
        let since = performance.now();
        await sleep(250); // getting going
        try {
          while (performance.now() < deadline) {
            check();
            const s = await n.getOutputState(port);
            if (s.stalled) break; // the hub says so (Pybricks)
            // otherwise: the position stays within a few degrees for 300 ms
            if (last == null || Math.abs(s.rotationCount - last) > 3) {
              last = s.rotationCount;
              since = performance.now();
            } else if (performance.now() - since > 300) break;
            await sleep(40);
          }
        } finally {
          await n.setMotor(port, 0).catch(() => {});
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
      // a sound recorded in the "my sound" tile, played by the phone
      async playClip(url, voice) {
        check();
        if (!isClip(url)) return;
        const a = playVoice(url, voice);
        clip = a;
        await Promise.race([a.done, sleep(20000)]);
        if (clip === a) clip = null;
        check();
      },
      async soundFile(name) {
        check();
        await files.playSound(name);
      },

      // the brick's screen: pictures and lines in logical 100 × 64 dots, y down (lib/lcd.js)
      async picture(id) {
        check();
        await nxt()?.drawShapes(pictureShapes(id, SCREEN.w, SCREEN.h), true);
      },
      async drawLine(x1, y1, x2, y2) {
        check();
        await nxt()?.drawShapes([{ kind: 'line', x1, y1, x2, y2 }]);
      },
      async drawCircle(x, y, r) {
        check();
        await nxt()?.drawShapes([{ kind: 'circle', x, y, r: Math.max(1, r) }]);
      },
      async drawDot(x, y) {
        check();
        await nxt()?.drawShapes([{ kind: 'dot', x, y }]);
      },
      async matrix(bits) {
        check();
        await nxt()?.showMatrix(bits);
      },
      async clearScreen() {
        check();
        await nxt()?.drawShapes([], true);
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
      /** "My remote": the value of the control with this name, 0 if there is none. */
      remote(name) {
        check();
        return useControlsStore().paramValue(String(name)) ?? 0;
      },
      async mailRead(box) {
        check();
        return (await mailbox.readOnce(box)) ?? '';
      },
    };
    c.apis.set(slot, api);
    return api;
  }

  /** Hold robot `slot` for this run: its Drive inputs wait, its Stop or disconnect stops the program. */
  function holdRobot(c, slot) {
    if (c.held.has(slot)) return;
    const d = useDriveStore(slot);
    const cn = useConnectionStore(slot);
    if (!cn.connected && !c.warned) {
      c.warned = true;
      out(slot === 1 ? t('program.noConnection') : t('fleet.notConnectedN', { n: slot }), 'info');
    }
    c.held.set(slot, [d.lock(t('program.owner')), d.onStop(() => stop()), cn.onDisconnected(() => stop())]);
  }

  /** Everything the run used stops: motors off, locks released. */
  async function letGo(c) {
    await Promise.all([...c.held.keys()].map(async (slot) => {
      const cn = useConnectionStore(slot);
      const d = useDriveStore(slot);
      if (cn.can('motors') || cn.nxt?.runsBlocksLocally) await d.setTracks(0, 0).catch(() => {});
      await cn.run((n) => n.stopAllMotors());
      d.steering.target = null; // a car's wheels go back to the middle with the next drive tick
    }));
    for (const [, [release, ...offs]] of c.held) {
      release();
      offs.forEach((off) => off?.());
    }
    c.held.clear();
  }

  /**
   * code: output of compile(); highlight(blockId|null) marks the running block.
   * python: output of compilePython() — on models with 'hubPrograms' the program
   * is uploaded and runs on the brick (the simulator still runs `code` here).
   */
  async function run(code, highlight = () => {}, { python, name = null, slots = [1] } = {}) {
    if (running.value) return;
    // competition: "the robot moves only during the round"
    if (useMatchStore().blocked) return out(t('match.waitStart'), 'info');
    runningName.value = name;
    const n = conn.nxt;
    // a program on the hub itself: robot 1 only (robots 2–4 are models driven from here)
    if (n && python && conn.can('hubPrograms') && !n.runsBlocksLocally) return runOnHub(n, python);
    highlighter = highlight;
    const c = { aborted: false, hats: [], timerStart: performance.now(), apis: new Map(), held: new Map() };
    ctx = c;
    running.value = true;
    output.value = [];
    try {
      // simulated hub: upload as to a real one (checks the protocol), then run here
      if (n && python && conn.can('hubPrograms')) await n.runPython(python.code);
      // on several robots: the same program on each, side by side
      for (const slot of slots.length ? slots : [1]) await new AsyncFunction('api', code)(createApi(c, slot));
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
      await letGo(c);
      highlighter(null);
      running.value = false;
      runningName.value = null;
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
      runningName.value = null;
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
      runningName.value = null;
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
    clip?.stop();
    clip = null;
  }

  /** What the MicroPython compiler needs on models that run programs on the hub, else null. */
  function pythonOptions() {
    if (!conn.can('hubPrograms')) return null;
    const r = drive.robot;
    return { ...conn.brick.hub, left: r.left, right: r.right, wheel: r.wheel, axle: r.axle, actionMotor: r.actionMotor, lightThreshold: kit.lightThreshold };
  }

  /** Run a saved program by its name, without the editor (a "My remote" button). */
  async function runProject(name, slots = [1]) {
    const json = projects.value[name];
    if (!json) return log.error(t('controls.programMissing', { name }));
    if (running.value) return;
    let compiled;
    try {
      const { compileProject } = await import('../features/blocks/compileProject.js');
      compiled = await compileProject(json, { brick: conn.brick, pythonOptions: pythonOptions() });
    } catch (e) {
      log.error(t('program.logError', { msg: e.message }));
      return;
    }
    return run(compiled.code, () => {}, { python: compiled.python, name, slots });
  }

  return { running, runningName, output, settings, projects, current, run, runProject, stop, uploadRxe, pythonOptions };
});
