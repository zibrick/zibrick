// Record drive commands and replay them.
import { defineStore } from 'pinia';
import { reactive } from 'vue';
import { persistedRef } from '../composables/persisted.js';
import { useDriveStore } from './drive.js';
import { useConnectionStore } from './connection.js';
import { useLogStore } from './log.js';
import { t } from '../i18n/index.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const useMacroStore = defineStore('macro', () => {
  const drive = useDriveStore();
  const conn = useConnectionStore();
  const log = useLogStore();

  const state = reactive({ recording: false, playing: false, events: [] });
  const saved = persistedRef('macros', {});
  let t0 = 0;
  let abort = null;

  drive.onCommand((cmd) => {
    if (state.recording) state.events.push({ at: Math.round(performance.now() - t0), ...cmd });
  });
  drive.onStop(() => stop());
  conn.onDisconnected(() => {
    stop();
    state.recording = false;
  });

  function startRecording() {
    state.events = [{ at: 0, type: 'drive', left: drive.out.left, right: drive.out.right }];
    t0 = performance.now();
    state.recording = true;
  }

  function stopRecording() {
    state.events.push({ at: Math.round(performance.now() - t0), type: 'drive', left: 0, right: 0 });
    state.recording = false;
  }

  async function play(events = state.events) {
    if (!conn.connected || state.playing || !events.length) return;
    state.playing = true;
    const release = drive.lock('macro');
    const ctrl = { aborted: false };
    abort = ctrl;
    const start = performance.now();
    try {
      for (const ev of events) {
        const wait = ev.at - (performance.now() - start);
        if (wait > 0) await sleep(wait);
        if (ctrl.aborted || !conn.connected) break;
        if (ev.type === 'drive') await drive.setTracks(ev.left, ev.right);
        else if (ev.type === 'action') drive.action(ev.long);
      }
    } catch (e) {
      log.error(t('log.macroError', { msg: e.message }));
    } finally {
      await drive.setTracks(0, 0).catch(() => {});
      release();
      state.playing = false;
    }
  }

  function stop() {
    if (abort) abort.aborted = true;
  }

  function save(name) {
    saved.value[name] = [...state.events];
  }

  return { state, saved, startRecording, stopRecording, play, stop, save };
});
