// Voice driving: the browser's speech recognition listens, lib/voice.js turns words into
// commands, the drive store moves the robot for a moment (each command is a short step,
// so a robot never drives away on a misheard word). Chrome sends the audio to Google's
// servers for recognition: the Drive tab says so next to the switch, and it is off by default.
import { ref, watch, getCurrentInstance, onBeforeUnmount } from 'vue';
import { parseCommand, voiceMove, carVoice, carInput, SPEEDS } from '@/lib/voice.js';
import { useDriveStore } from '@/stores/drive.js';
import { useConnectionStore } from '@/stores/connection.js';
import { beep } from '@/lib/robots.js';
import { speechLang } from '@/i18n/index.js';
import { haptic } from '@/lib/haptics.js';

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition ?? window.webkitSpeechRecognition : null;
export const voiceSupported = !!Recognition;

const listening = ref(false);
const heard = ref(''); // the last phrase, shown under the button
const command = ref(null);
let rec = null;
let stepTimer = null;
let speed = 1;
// shared by every mic button: a train or a car going on until "stop"
let going = null; // a train: its command, to change the speed on the way
let car = null; // a car: { dir, steer }
let users = 0; // mounted components using the voice: the last one gone switches it off
const hooked = new WeakSet(); // drive stores already told to forget the way on any stop
let quickEnds = 0; // the recognizer ended right after starting, again and again: something is wrong
let startedAt = 0;

export function useVoice() {
  const drive = useDriveStore();
  const conn = useConnectionStore();

  const forget = () => {
    clearTimeout(stepTimer);
    going = null;
    car = null;
  };
  function stopMove() {
    forget();
    drive.setInput('voice', 0, 0);
  }
  // Stop button, stuck, a "stop" color: "faster" must not start the robot again afterwards
  if (!hooked.has(drive)) {
    hooked.add(drive);
    drive.onStop(forget);
  }
  function run(cmd) {
    command.value = cmd;
    haptic('press');
    // a car keeps going: forward / back / left / right change the way, "stop" stops
    const next = drive.isCar ? carVoice(car, cmd) : null;
    if (next) {
      clearTimeout(stepTimer);
      car = next;
      const c = carInput(car, speed);
      drive.setInput('voice', c.x, c.y);
      return;
    }
    const opts = { train: !!drive.robot.train };
    const m = voiceMove(cmd, speed, opts);
    if (m) {
      clearTimeout(stepTimer);
      going = m.ms === Infinity ? cmd : null;
      drive.setInput('voice', m.x, m.y);
      if (!going) stepTimer = setTimeout(stopMove, m.ms);
    } else if (cmd === 'stop') {
      stopMove();
      drive.stopAll();
    } else if (cmd === 'horn') conn.run((n) => beep(n));
    else if (cmd === 'action') drive.action(false);
    else if (cmd === 'faster' || cmd === 'slower') {
      speed = cmd === 'faster' ? Math.min(SPEEDS.length - 1, speed + 1) : Math.max(0, speed - 1);
      // on the way (a train, a car) the speed changes at once
      if (car && (drive.inputs.voice?.x || drive.inputs.voice?.y)) {
        const c = carInput(car, speed);
        drive.setInput('voice', c.x, c.y);
      } else if (going && drive.inputs.voice?.y) {
        const g = voiceMove(going, speed, opts);
        drive.setInput('voice', g.x, Math.sign(drive.inputs.voice.y) * Math.abs(g.y));
      }
    }
  }

  function start() {
    if (!Recognition || listening.value) return;
    const r = new Recognition();
    rec = r;
    quickEnds = 0;
    r.lang = speechLang();
    r.continuous = true;
    r.interimResults = true; // react to a word before the phrase ends: faster for driving
    let done = -1; // results already acted on
    // a recognizer switched off and replaced (quick off-on) must not act or restart any more
    r.onresult = (e) => {
      if (rec !== r) return;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = e.results[i][0].transcript;
        heard.value = text.trim();
        const cmd = parseCommand(text);
        // an interim result may repeat: act once per result, again only if its command changes
        if (cmd && (i > done || cmd !== command.value)) {
          done = i;
          run(cmd);
        }
      }
    };
    // Chrome stops listening after a pause: start again while the switch is on
    // (but not in a loop when it ends at once because of an error: no microphone, no network)
    r.onend = () => {
      if (rec !== r || !listening.value) return;
      quickEnds = performance.now() - startedAt < 1000 ? quickEnds + 1 : 0;
      if (quickEnds > 3) return stop();
      try {
        startedAt = performance.now();
        r.start();
      } catch {
        stop();
      }
    };
    r.onerror = (e) => {
      if (rec !== r) return;
      if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(e.error)) stop();
    };
    listening.value = true;
    try {
      startedAt = performance.now();
      r.start();
    } catch {
      stop();
    }
  }
  function stop() {
    listening.value = false;
    const r = rec;
    rec = null;
    r?.stop();
    stopMove();
  }
  watch(() => conn.connected, (on) => !on && stopMove());
  // the microphone doesn't go on listening after the Drive tab and the remote are gone
  if (getCurrentInstance()) {
    users++;
    onBeforeUnmount(() => {
      if (--users === 0 && listening.value) stop();
    });
  }

  return { listening, heard, command, start, stop, toggle: () => (listening.value ? stop() : start()) };
}
