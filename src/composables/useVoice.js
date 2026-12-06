// Voice driving: the browser's speech recognition listens, lib/voice.js turns words into
// commands, the drive store moves the robot for a moment (each command is a short step,
// so a robot never drives away on a misheard word). Chrome sends the audio to Google's
// servers for recognition: the Drive tab says so next to the switch, and it is off by default.
import { ref, watch } from 'vue';
import { parseCommand, MOVES, SPEEDS } from '@/lib/voice.js';
import { useDriveStore } from '@/stores/drive.js';
import { useConnectionStore } from '@/stores/connection.js';
import { beep } from '@/lib/robots.js';
import { speechLang } from '@/i18n/index.js';

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition ?? window.webkitSpeechRecognition : null;
export const voiceSupported = !!Recognition;

const listening = ref(false);
const heard = ref(''); // the last phrase, shown under the button
const command = ref(null);
let rec = null;
let stepTimer = null;
let speed = 1;

export function useVoice() {
  const drive = useDriveStore();
  const conn = useConnectionStore();

  function stopMove() {
    clearTimeout(stepTimer);
    drive.setInput('voice', 0, 0);
  }
  function run(cmd) {
    command.value = cmd;
    navigator.vibrate?.(15);
    if (MOVES[cmd]) {
      const m = MOVES[cmd];
      clearTimeout(stepTimer);
      drive.setInput('voice', m.x * SPEEDS[speed], m.y * SPEEDS[speed]);
      stepTimer = setTimeout(stopMove, m.ms);
    } else if (cmd === 'stop') {
      stopMove();
      drive.stopAll();
    } else if (cmd === 'horn') conn.run((n) => beep(n));
    else if (cmd === 'action') drive.action(false);
    else if (cmd === 'faster') speed = Math.min(SPEEDS.length - 1, speed + 1);
    else if (cmd === 'slower') speed = Math.max(0, speed - 1);
  }

  function start() {
    if (!Recognition || listening.value) return;
    rec = new Recognition();
    rec.lang = speechLang();
    rec.continuous = true;
    rec.interimResults = true; // react to a word before the phrase ends: faster for driving
    let done = -1; // results already acted on
    rec.onresult = (e) => {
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
    rec.onend = () => {
      if (listening.value) {
        try {
          rec.start();
        } catch {
          listening.value = false;
        }
      }
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') listening.value = false;
    };
    listening.value = true;
    rec.start();
  }
  function stop() {
    listening.value = false;
    rec?.stop();
    rec = null;
    stopMove();
  }
  watch(() => conn.connected, (on) => !on && stopMove());

  return { listening, heard, command, start, stop, toggle: () => (listening.value ? stop() : start()) };
}
