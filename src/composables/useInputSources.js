// Keyboard, gamepad and device-tilt input sources feeding the robots (stores/fleet.js): the
// target robots, or in per-player mode WASD → the first robot, arrows → the second, gamepad i →
// robot i. Whether each source is on is the Drive tab's setting (robot 1's drive settings).
import { onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useDriveStore } from '../stores/drive.js';
import { useFleetStore } from '../stores/fleet.js';
import { useLogStore } from '../stores/log.js';
import { useControlsStore } from '../stores/controls.js';
import { padMap, readPadState } from '../lib/gamepadMap.js';
import { getPads } from '../lib/gamepads.js';

// Shared status, readable from any component (e.g. the drive panel).
export const gamepadName = ref(null);
// false when the browser doesn't know the pad's layout (Gamepad.mapping isn't "standard")
export const gamepadStandard = ref(true);
// the button mapping window is open: the pads don't drive (components/GamepadMapDialog.vue)
export const gamepadMapping = ref(false);
export const tiltAvailable = 'DeviceOrientationEvent' in window && navigator.maxTouchPoints > 0;
const tiltZero = { beta: null, gamma: null };

// tilting the phone this far (at sensitivity 1) gives full speed
const FULL_TILT_DEG = 30;

export async function calibrateTilt() {
  // iOS needs an explicit permission request from a user gesture
  if (typeof DeviceOrientationEvent?.requestPermission === 'function') {
    const res = await DeviceOrientationEvent.requestPermission();
    if (res !== 'granted') throw new Error('Motion permission denied');
  }
  tiltZero.beta = null;
  tiltZero.gamma = null;
}

/** Install global keyboard / gamepad / tilt listeners. Call once, in App. */
export function useInputSources() {
  const store = useDriveStore();
  const fleet = useFleetStore();
  const log = useLogStore();
  // "My remote" on the screen has its own keys and gamepad bindings
  const controls = useControlsStore();

  // ---------- keyboard ----------
  const keys = new Set();
  let actionKeyDownAt = 0;
  // set: 'wasd', 'arrows', or null for both
  function keyVector(set = null) {
    const w = set !== 'arrows';
    const a = set !== 'wasd';
    const up = (w && keys.has('KeyW')) || (a && keys.has('ArrowUp'));
    const down = (w && keys.has('KeyS')) || (a && keys.has('ArrowDown'));
    const left = (w && keys.has('KeyA')) || (a && keys.has('ArrowLeft'));
    const right = (w && keys.has('KeyD')) || (a && keys.has('ArrowRight'));
    const slow = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 0.5 : 1;
    const y = (up ? 1 : 0) - (down ? 1 : 0);
    const x = (right ? 1 : 0) - (left ? 1 : 0);
    // Q / E: sideways (mecanum wheels; other robots ignore it)
    const side = w ? (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0) : 0;
    // when only turning, use a gentler spin
    return { x: x * (y || side ? 1 : 0.7) * slow, y: y * slow, side: side * slow };
  }
  function sendKeys() {
    if (fleet.settings.perPlayer) {
      const [p1, p2] = [fleet.playerSlot(0), fleet.playerSlot(1)];
      const v1 = keyVector('wasd');
      const v2 = keyVector('arrows');
      if (p1) fleet.inputTo(p1, 'keyboard', v1.x, v1.y, v1.side);
      if (p2) fleet.inputTo(p2, 'keyboard', v2.x, v2.y);
    } else {
      const v = keyVector();
      fleet.input('keyboard', v.x, v.y, v.side);
    }
  }
  function isTyping(e) {
    const t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  }
  function onKeyDown(e) {
    if (!store.settings.keyboard || controls.active || isTyping(e)) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) actionKeyDownAt = performance.now();
      return;
    }
    if (e.code === 'Escape' || e.code === 'KeyX') {
      fleet.stopAll();
      return;
    }
    if (/^(Key[WASDQE]|Arrow|Shift)/.test(e.code)) {
      if (e.code.startsWith('Arrow')) e.preventDefault();
      keys.add(e.code);
      sendKeys();
    }
  }
  function onKeyUp(e) {
    if (e.code === 'Space' && actionKeyDownAt && store.settings.keyboard && !isTyping(e)) {
      const long = performance.now() - actionKeyDownAt > 500;
      actionKeyDownAt = 0;
      fleet.action(long, fleet.settings.perPlayer ? fleet.playerSlot(0) : null);
      return;
    }
    keys.delete(e.code);
    sendKeys();
  }
  function onBlur() {
    // safety: never keep driving when the tab loses focus
    keys.clear();
    for (const src of ['keyboard', 'joystick', 'gamepad', 'twinStick', 'mecanumTurn']) fleet.release(src);
  }
  function onVisibility() {
    if (!document.hidden) return;
    onBlur();
    fleet.release('tilt');
    // a locked phone or another app: the robots stop, also when driven by voice
    // (speech recognition doesn't hear "stop" in the background); a program keeps running
    for (const slot of fleet.settings.robots) {
      const d = fleet.drive(slot);
      if (!d.lockedBy && (d.out.left || d.out.right || Object.values(d.inputs).some((v) => v.x || v.y || v.side))) d.stopAll();
    }
  }

  // ---------- gamepad ----------
  let raf = 0;
  const prevButtons = {}; // gamepad index → buttons pressed last time
  const triggerMem = {}; // gamepad index → the way its triggers drove (gamepadMap.js triggerDrive)
  let padSlots = []; // per player: the robots a gamepad drove last time
  function pollGamepad() {
    raf = requestAnimationFrame(pollGamepad);
    if (!store.settings.gamepad || controls.active || gamepadMapping.value) return;
    const pads = getPads();
    if (!pads.length) {
      if (gamepadName.value) {
        gamepadName.value = null;
        fleet.release('gamepad');
      }
      return;
    }
    gamepadName.value = pads[0].id;
    gamepadStandard.value = pads[0].mapping === 'standard';
    // one gamepad drives the target robots; per player, gamepad i drives robot i
    if (!fleet.settings.perPlayer) return readPad(pads[0], null);
    const now = [];
    pads.forEach((gp, i) => {
      const slot = fleet.playerSlot(i);
      if (slot) {
        readPad(gp, slot);
        now.push(slot);
      }
    });
    // a gamepad unplugged: its robot doesn't drive on to the last stick position
    for (const s of padSlots) if (!now.includes(s)) fleet.inputTo(s, 'gamepad', 0, 0);
    padSlots = now;
  }
  function readPad(gp, slot) {
    const send = (x, y, side) => (slot ? fleet.inputTo(slot, 'gamepad', x, y, side) : fleet.input('gamepad', x, y, side));
    // the stick (or the triggers: gas / reverse, and the d-pad), with the user's button mapping
    triggerMem[gp.index] ??= {};
    const st = readPadState(gp, padMap(store.settings.gamepadMap), store.settings.gamepadStick, triggerMem[gp.index]);
    const mec = fleet.drive(slot ?? fleet.targets[0] ?? 1).isMecanum;
    if (mec && gp.mapping === 'standard') {
      // mecanum: the left stick moves the robot any way (forward and sideways), the right one turns it
      const dz = (v) => (Math.abs(v) < 0.12 ? 0 : v);
      send(dz(gp.axes[2] ?? 0), st.y, dz(gp.axes[0] ?? 0));
    } else send(st.x, st.y);
    const prev = prevButtons[gp.index] ?? [];
    const edge = (a) => st.pressed.includes(a) && !prev.includes(a);
    if (edge('action')) fleet.action(false, slot);
    if (edge('actionLong')) fleet.action(true, slot);
    if (edge('stop')) (slot ? fleet.drive(slot).stopAll() : fleet.stopAll());
    if (edge('horn')) fleet.runOnTargets((n) => n.playTone(880, 150), slot);
    prevButtons[gp.index] = st.pressed;
  }

  // ---------- device tilt: steer by tilting the phone ----------
  function onOrientation(e) {
    if (!store.settings.tilt || e.beta == null) return;
    if (tiltZero.beta == null) {
      tiltZero.beta = e.beta;
      tiltZero.gamma = e.gamma;
    }
    // landscape vs portrait: swap axes so "tilt away" is always forward
    const landscape = Math.abs(window.orientation ?? screen.orientation?.angle ?? 0) === 90;
    let pitch = landscape ? -(e.gamma - tiltZero.gamma) : -(e.beta - tiltZero.beta);
    let roll = landscape ? e.beta - tiltZero.beta : e.gamma - tiltZero.gamma;
    if ((screen.orientation?.angle ?? 0) === 270) {
      pitch = -pitch;
      roll = -roll;
    }
    const k = store.settings.tiltSensitivity / FULL_TILT_DEG;
    fleet.input('tilt', roll * k, pitch * k);
  }

  watch(
    () => store.settings.tilt,
    (on) => {
      if (on) calibrateTilt().catch((e) => log.error(e.message));
      else fleet.release('tilt');
    },
  );
  watch(
    () => store.settings.keyboard,
    (on) => !on && fleet.release('keyboard'),
  );
  watch(
    () => store.settings.gamepad,
    (on) => !on && fleet.release('gamepad'),
  );
  watch(gamepadMapping, (on) => on && fleet.release('gamepad'));
  // switching per player on or off: what the keys and pads held goes
  watch(() => fleet.settings.perPlayer, () => {
    keys.clear();
    fleet.release('keyboard');
    fleet.release('gamepad');
  });

  onMounted(() => {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('deviceorientation', onOrientation);
    raf = requestAnimationFrame(pollGamepad);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('deviceorientation', onOrientation);
    cancelAnimationFrame(raf);
  });

}
