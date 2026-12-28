import { defineStore } from 'pinia';
import { ref } from 'vue';
import { useConnectionStore } from './connection.js';
import { useLogStore } from './log.js';
import { t } from '../i18n/index.js';
import { readZip, writeZip } from '../lib/zip.js';

/** Files a program on the brick writes its measurements to. */
export const LOG_FILE = /\.(csv|log)$/i;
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

  // one file to the brick, replacing one with the same name
  async function putFile(n, name, data) {
    transfer.value = { name, done: 0, total: data.length, dir: 'up' };
    try {
      await n.deleteFile(name).catch(() => {}); // OPEN_WRITE fails if the file exists
      await n.uploadFile(name, data, (done) => (transfer.value.done = done));
      log.info(t('log.uploaded', { name, n: data.length }));
    } finally {
      transfer.value = null;
    }
  }

  /** Bytes made by the app (a recorded sound) to the brick as `name`. */
  async function put(name, data) {
    await withBusy(() => conn.run((n) => putFile(n, name, data)));
    await refresh();
  }

  async function upload(file) {
    const data = new Uint8Array(await file.arrayBuffer());
    const name = file.name.slice(0, 19);
    await withBusy(() => conn.run((n) => putFile(n, name, data)));
    await refresh();
  }

  /** A backup archive (.zip from backup()) → every file in it back onto the brick. */
  async function restore(file) {
    const entries = await readZip(await file.arrayBuffer());
    await withBusy(() =>
      conn.run(async (n) => {
        for (const [name, data] of entries) await putFile(n, name, data);
        log.info(t('files.restored', { n: entries.size }));
      }),
    );
    await refresh();
  }

  // "<brick name>-<what>-YYYY-MM-DD" for files saved to the computer
  function stamp(what) {
    const brick = (conn.device?.name || conn.brick.id).replace(/[^A-Za-z0-9_-]+/g, '_');
    const d = new Date();
    return `${brick}-${what}-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // download the listed files one by one; a file the brick refuses to open is skipped
  async function fetchAll(n, list) {
    const out = {};
    for (const [i, f] of list.entries()) {
      transfer.value = { name: `${i + 1}/${list.length} ${f.name}`, done: 0, total: 1, dir: 'down' };
      try {
        out[f.name] = await n.downloadFile(f.name, (done, total) => Object.assign(transfer.value, { done, total: total ?? 1 }));
      } catch (e) {
        if (e?.name !== 'LcpError' && !/^LCP /.test(e?.message ?? '')) throw e;
        log.warn(t('files.skipped', { name: f.name, e: e.message }));
      }
    }
    transfer.value = null;
    return out;
  }

  /**
   * What programs on the brick recorded: every .csv and .log (NXT-G datalogs, NXC files). One file is saved
   * as it is, several in one .zip. Returns how many.
   */
  const downloadLogs = () =>
    withBusy(() =>
      conn.run(async (n) => {
        const list = (await n.listFiles('*.*')).filter((f) => LOG_FILE.test(f.name));
        if (!list.length) return log.info(t('files.noLogs'));
        const out = await fetchAll(n, list);
        const names = Object.keys(out);
        if (names.length === 1) saveBlob(names[0].split('/').pop(), out[names[0]], 'text/plain');
        else if (names.length) saveBlob(`${stamp('logs')}.zip`, writeZip(out), 'application/zip');
        log.info(t('files.logsSaved', { n: names.length }));
      }).finally(() => (transfer.value = null)),
    );

  /** Every file on the brick into one .zip, saved to the computer. */
  const backup = () =>
    withBusy(() =>
      conn.run(async (n) => {
        const list = await n.listFiles('*.*');
        const out = {};
        const skipped = [];
        for (const [i, f] of list.entries()) {
          transfer.value = { name: `${i + 1}/${list.length} ${f.name}`, done: 0, total: 1, dir: 'down' };
          try {
            out[f.name] = await n.downloadFile(f.name, (done, total) => Object.assign(transfer.value, { done, total: total ?? 1 }));
          } catch (e) {
            // the brick refused this one file (listed but cannot be opened): keep the rest
            if (e?.name !== 'LcpError' && !/^LCP /.test(e?.message ?? '')) throw e;
            skipped.push(f.name);
            log.warn(t('files.skipped', { name: f.name, e: e.message }));
          }
        }
        transfer.value = null;
        const brick = (conn.device?.name || conn.brick.id).replace(/[^A-Za-z0-9_-]+/g, '_');
        const d = new Date();
        const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        saveBlob(`${brick}-files-${date}.zip`, writeZip(out), 'application/zip');
        log.info(t('files.backedUp', { n: Object.keys(out).length }));
      }).finally(() => (transfer.value = null)),
    );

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

  return { files, busy, transfer, currentProgram, refresh, startProgram, stopProgram, put, upload, restore, backup, downloadLogs, download, remove, playSound };
});
