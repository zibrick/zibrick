import { defineStore } from 'pinia';
import { ref } from 'vue';
import { useConnectionStore } from './connection.js';
import { useLogStore } from './log.js';
import { t } from '../i18n/index.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function saveBlob(name, data, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const useFilesStore = defineStore('files', () => {
  const conn = useConnectionStore();
  const log = useLogStore();

  const files = ref([]);
  const busy = ref(false);
  const transfer = ref(null); // { name, done, total, dir }
  const currentProgram = ref(null);

  conn.onDisconnected(() => {
    files.value = [];
    currentProgram.value = null;
    transfer.value = null;
    busy.value = false;
  });

  async function withBusy(fn) {
    busy.value = true;
    try {
      return await fn();
    } finally {
      busy.value = false;
    }
  }

  const refresh = (pattern = '*.*') =>
    withBusy(() =>
      conn.run(async (n) => {
        files.value = await n.listFiles(pattern);
        currentProgram.value = conn.can('programs') ? await n.getCurrentProgramName() : null;
      }),
    );

  // The brick runs one program at a time: stop the running one and wait until
  // it has really ended (up to 2 s) before starting the next.
  const startProgram = (name) =>
    conn.run(async (n) => {
      const running = () => n.getCurrentProgramName().catch(() => null);
      if (await running()) {
        await n.stopProgram().catch(() => {});
        for (let i = 0; i < 20 && (await running()); i++) await sleep(100);
      }
      await n.startProgram(name);
      currentProgram.value = name;
      log.info(t('log.started', { name }));
      if (name.endsWith('.nxj')) log.warn(t('log.lejosTakesBt'));
    });

  const stopProgram = () =>
    conn.run(async (n) => {
      await n.stopProgram();
      currentProgram.value = null;
      log.info(t('log.programStopped'));
    });

  async function upload(file) {
    const data = new Uint8Array(await file.arrayBuffer());
    const name = file.name.slice(0, 19);
    await withBusy(() =>
      conn.run(async (n) => {
        transfer.value = { name, done: 0, total: data.length, dir: 'up' };
        try {
          await n.deleteFile(name).catch(() => {}); // OPEN_WRITE fails if the file exists
          await n.uploadFile(name, data, (done) => (transfer.value.done = done));
          log.info(t('log.uploaded', { name, n: data.length }));
        } finally {
          transfer.value = null;
        }
      }),
    );
    await refresh();
  }

  const download = (name) =>
    withBusy(() =>
      conn.run(async (n) => {
        transfer.value = { name, done: 0, total: 1, dir: 'down' };
        try {
          const data = await n.downloadFile(name, (done, total) => Object.assign(transfer.value, { done, total }));
          saveBlob(name, data);
        } finally {
          transfer.value = null;
        }
      }),
    );

  async function remove(name) {
    await conn.run(async (n) => {
      await n.deleteFile(name);
      log.info(t('log.deleted', { name }));
    });
    await refresh();
  }

  const playSound = (name, loop = false) => conn.run((n) => n.playSoundFile(name, loop));

  return { files, busy, transfer, currentProgram, refresh, startProgram, stopProgram, upload, download, remove, playSound };
});
