// leJOS "MINDdroid connector" extensions: the brick can ask the host to
// speak a text or vibrate, and reports a magic firmware version.
import { defineStore } from 'pinia';
import { watch } from 'vue';
import { CMD } from '../lib/nxt.js';
import { persistedReactive } from '../composables/persisted.js';
import { useConnectionStore } from './connection.js';
import { useDriveStore } from './drive.js';
import { useLogStore } from './log.js';
import { t, speechLang } from '../i18n/index.js';

export const useLejosStore = defineStore('lejos', () => {
  const conn = useConnectionStore();
  const drive = useDriveStore();
  const log = useLogStore();
  const settings = persistedReactive('lejos', { speak: true, vibrate: true });

  conn.onMessage((msg) => {
    if (msg[1] === CMD.SAY_TEXT) {
      let text = '';
      for (let i = 2; i < msg.length && msg[i]; i++) text += String.fromCharCode(msg[i]);
      log.info(t('log.nxtSays', { text }));
      if (settings.speak && 'speechSynthesis' in window) {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = speechLang();
        speechSynthesis.speak(u);
      }
    } else if (msg[1] === CMD.VIBRATE_PHONE) {
      if (settings.vibrate && navigator.vibrate) navigator.vibrate(msg[2] * 10);
    }
  });

  watch(
    () => conn.firmware,
    (fw) => {
      if (fw?.isLejosMindDroid) {
        drive.settings.robot = 'lejos';
        log.info(t('log.lejosDetected'));
      }
    },
  );

  return { settings };
});
