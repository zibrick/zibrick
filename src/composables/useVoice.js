// Voice driving: the browser's speech recognition listens, lib/voice.js turns words into
// commands for the robots the Drive tab drives. A tank's command is a short step, so it never
// drives away on a misheard word; a train or a car goes on until "stop". Chrome sends the audio
// to Google's servers for recognition: the microphone button is off until pressed.
import { ref, watch, getCurrentInstance, onBeforeUnmount } from 'vue';
import { parseCommand, voiceMove, carVoice, carInput, SPEEDS } from '@/lib/voice.js';
import { useDriveStore } from '@/stores/drive.js';
import { useFleetStore } from '@/stores/fleet.js';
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
let lastSign = 0; // the recognizer last showed it is alive (started, heard sound, a result)
let restartTimer = 0;
let watchTimer = 0;
const DEAF_MS = 20000;

export function useVoice() {
  // the words go to the robots the Drive tab drives (one, or all); whether "left" is a car's
  // steering or a tank's spin follows robot 1, the main one
  const drive = useDriveStore();
  const fleet = useFleetStore();
  let said = { x: 0, y: 0 }; // what the voice gives now
  const send = (x, y) => {
    said = { x, y };
    fleet.input('voice', x, y);
  };

  const forget = () => {
    clearTimeout(stepTimer);
    going = null;
    car = null;
  };
  function stopMove() {
    forget();
    send(0, 0);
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
      send(c.x, c.y);
      return;
    }
    const opts = { train: !!drive.robot.train };
    const m = voiceMove(cmd, speed, opts);
    if (m) {
      clearTimeout(stepTimer);
      going = m.ms === Infinity ? cmd : null;
      send(m.x, m.y);
      if (!going) stepTimer = setTimeout(stopMove, m.ms);
    } else if (cmd === 'stop') {
      stopMove();
      fleet.stopAll();
    } else if (cmd === 'horn') fleet.runOnTargets((n) => beep(n));
    else if (cmd === 'action') fleet.action(false);
    else if (cmd === 'faster' || cmd === 'slower') {
      speed = cmd === 'faster' ? Math.min(SPEEDS.length - 1, speed + 1) : Math.max(0, speed - 1);
      // on the way (a train, a car) the speed changes at once
      if (car && (said.x || said.y)) {
        const c = carInput(car, speed);
        send(c.x, c.y);
      } else if (going && said.y) {
        const g = voiceMove(going, speed, opts);
        send(g.x, Math.sign(said.y) * Math.abs(g.y));
      }
    }
  }

  // Chrome stops listening after a pause or a phrase: while the switch is on, a new recognizer
  // starts each time. A fresh one, not the same one again: on Android (Mi 9) restarting the ended
  // recognizer sometimes does nothing, and the button stayed on with nobody listening.
  function launch() {
    clearTimeout(restartTimer);
    restartTimer = 0;
    if (!listening.value) return;
    const r = new Recognition();
    rec = r;
    r.lang = speechLang();
    r.continuous = true;
    r.interimResults = true; // react to a word before the phrase ends: faster for driving
    let done = -1; // results already acted on
    const alive = () => (lastSign = performance.now());
    // a recognizer switched off and replaced must not act or restart any more
    r.onstart = r.onaudiostart = r.onspeechstart = () => rec === r && alive();
    r.onresult = (e) => {
      if (rec !== r) return;
      alive();
      quickEnds = 0;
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
    r.onend = () => {
      if (rec !== r || !listening.value) return;
      rec = null;
      // ended at once again and again (no network, the microphone busy): wait longer each time,
      // up to 5 s, instead of a hot loop; the switch stays on
      quickEnds = performance.now() - startedAt < 1000 ? quickEnds + 1 : 0;
      restartTimer = setTimeout(launch, quickEnds ? Math.min(5000, 250 * 2 ** quickEnds) : 100);
    };
    r.onerror = (e) => {
      if (rec !== r) return;
      if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(e.error)) stop();
    };
    startedAt = lastSign = performance.now();
    try {
      r.start();
    } catch {
      rec = null;
      restartTimer = setTimeout(launch, 1000);
    }
  }
  // the last guard: a recognizer that went quiet without "end" (seen on Android) is replaced;
  // in silence that costs nothing, a session that hears speech sends results and stays
  function watchdog() {
    if (!listening.value) return;
    if (rec && performance.now() - lastSign > DEAF_MS) {
      const r = rec;
      rec = null;
      try {
        r.abort();
      } catch {
        /* already gone */
      }
      launch();
    } else if (!rec && !restartTimer) launch();
  }
  function start() {
    if (!Recognition || listening.value) return;
    listening.value = true;
    quickEnds = 0;
    clearInterval(watchTimer);
    watchTimer = setInterval(watchdog, 3000);
    launch();
  }
  function stop() {
    listening.value = false;
    clearTimeout(restartTimer);
    restartTimer = 0;
    clearInterval(watchTimer);
    const r = rec;
    rec = null;
    try {
      r?.abort();
    } catch {
      /* already gone */
    }
    stopMove();
  }
  // a robot that drops off does not drive on to the voice's last command when it comes back
  watch(() => fleet.connectedSlots.length, (n, was) => n < was && stopMove());
  // the microphone doesn't go on listening after the Drive tab and the remote are gone
  if (getCurrentInstance()) {
    users++;
    onBeforeUnmount(() => {
      if (--users === 0 && listening.value) stop();
    });
  }

  return { listening, heard, command, start, stop, toggle: () => (listening.value ? stop() : start()) };
}
