// Keyboard, gamepad and device-tilt input sources feeding the drive store.
import { onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useDriveStore } from '../stores/drive.js';
import { useConnectionStore } from '../stores/connection.js';
import { useLogStore } from '../stores/log.js';
import { useControlsStore } from '../stores/controls.js';

// Shared status, readable from any component (e.g. the drive panel).
export const gamepadName = ref(null);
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
  const conn = useConnectionStore();
  const log = useLogStore();
  // "My remote" on the screen has its own keys and gamepad bindings
  const controls = useControlsStore();

  // ---------- keyboard ----------
  const keys = new Set();
  let actionKeyDownAt = 0;
  function keyVector() {
    const up = keys.has('KeyW') || keys.has('ArrowUp');
    const down = keys.has('KeyS') || keys.has('ArrowDown');
    const left = keys.has('KeyA') || keys.has('ArrowLeft');
    const right = keys.has('KeyD') || keys.has('ArrowRight');
    const slow = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 0.5 : 1;
    const y = (up ? 1 : 0) - (down ? 1 : 0);
    const x = (right ? 1 : 0) - (left ? 1 : 0);
    // when only turning, use a gentler spin
    return { x: x * (y ? 1 : 0.7) * slow, y: y * slow };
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
      store.stopAll();
      return;
    }
    if (/^(Key[WASD]|Arrow|Shift)/.test(e.code)) {
      if (e.code.startsWith('Arrow')) e.preventDefault();
      keys.add(e.code);
      const v = keyVector();
      store.setInput('keyboard', v.x, v.y);
    }
  }
  function onKeyUp(e) {
    if (e.code === 'Space' && actionKeyDownAt && store.settings.keyboard && !isTyping(e)) {
      const long = performance.now() - actionKeyDownAt > 500;
      actionKeyDownAt = 0;
      store.action(long);
      return;
    }
    keys.delete(e.code);
    const v = keyVector();
    store.setInput('keyboard', v.x, v.y);
  }
  function onBlur() {
    // safety: never keep driving when the tab loses focus
    keys.clear();
    store.setInput('keyboard', 0, 0);
    store.setInput('joystick', 0, 0);
    store.setInput('gamepad', 0, 0);
    store.setInput('twinStick', 0, 0);
  }
  function onVisibility() {
    if (!document.hidden) return;
    onBlur();
    store.setInput('tilt', 0, 0);
    // a locked phone or another app: the robot stops, also when driven by voice
    // (speech recognition doesn't hear "stop" in the background); a program keeps running
    if (!store.lockedBy && (store.out.left || store.out.right || Object.values(store.inputs).some((v) => v.x || v.y))) store.stopAll();
  }

  // ---------- gamepad ----------
  let raf = 0;
  const prevButtons = [];
  function pollGamepad() {
    raf = requestAnimationFrame(pollGamepad);
    if (!store.settings.gamepad || controls.active) return;
    const pads = navigator.getGamepads?.() ?? [];
    const gp = [...pads].find((p) => p && p.connected);
    if (!gp) {
      if (gamepadName.value) {
        gamepadName.value = null;
        store.setInput('gamepad', 0, 0);
      }
      return;
    }
    gamepadName.value = gp.id;
    // left stick, or triggers (RT forward / LT back) + left stick X for car-style driving
    let x = gp.axes[0] ?? 0;
    let y = -(gp.axes[1] ?? 0);
    const rt = gp.buttons[7]?.value ?? 0;
    const lt = gp.buttons[6]?.value ?? 0;
    if (rt > 0.05 || lt > 0.05) y = rt - lt;
    // d-pad
    if (gp.buttons[12]?.pressed) y = 1;
    if (gp.buttons[13]?.pressed) y = -1;
    if (gp.buttons[14]?.pressed) x = -1;
    if (gp.buttons[15]?.pressed) x = 1;
    store.setInput('gamepad', Math.abs(x) < 0.08 ? 0 : x, Math.abs(y) < 0.08 ? 0 : y);

    const pressed = gp.buttons.map((b) => b.pressed);
    const edge = (i) => pressed[i] && !prevButtons[i];
    if (edge(0)) store.action(false); // A / Cross
    if (edge(1)) store.action(true); // B / Circle
    if (edge(3)) store.stopAll(); // Y / Triangle
    if (edge(2)) conn.run((n) => n.playTone(880, 150)); // X / Square: horn
    pressed.forEach((p, i) => (prevButtons[i] = p));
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
    store.setInput('tilt', roll * k, pitch * k);
  }

  watch(
    () => store.settings.tilt,
    (on) => {
      if (on) calibrateTilt().catch((e) => log.error(e.message));
      else store.setInput('tilt', 0, 0);
    },
  );
  watch(
    () => store.settings.keyboard,
    (on) => !on && store.setInput('keyboard', 0, 0),
  );
  watch(
    () => store.settings.gamepad,
    (on) => !on && store.setInput('gamepad', 0, 0),
  );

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
