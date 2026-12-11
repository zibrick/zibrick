// Profiles (lib/storage.js): one set of programs, remotes and settings each — per child, per build,
// per kit; a profile remembers its last model but is not tied to it. Switching reloads the page,
// so every store starts from the new profile's data.
import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import {
  getProfiles, profileValue, addProfile, renameProfile, removeProfile, selectProfile,
  exportProfile, isProfileFile, usingDatabase, flush,
} from '../lib/storage.js';
import { BRICKS } from '../lib/bricks/index.js';
import { migrateProfile } from '../lib/migrations.js';
import { saveBlob } from './files.js';
import { useConnectionStore } from './connection.js';
import { tr } from '../i18n/index.js';

export const useProfilesStore = defineStore('profiles', () => {
  const conn = useConnectionStore();
  const state = ref(getProfiles());
  const refresh = () => (state.value = getProfiles());

  const available = usingDatabase();
  const list = computed(() =>
    (state.value?.list ?? []).map((p) => {
      const model = BRICKS[profileValue(p.id, 'connection')?.model] ?? BRICKS.nxt;
      return { ...p, model: tr(model.title), programs: Object.keys(profileValue(p.id, 'projects') ?? {}).length, current: p.id === state.value.current };
    }),
  );
  const current = computed(() => list.value.find((p) => p.current) ?? null);

  async function switchTo(id) {
    if (id === state.value?.current) return;
    if (conn.connected) await conn.disconnect().catch(() => {});
    await selectProfile(id);
    // start on the first tab: the last one may not exist for the other profile's model
    localStorage.removeItem('webnxt.lastTab');
    location.hash = '#/';
    location.reload();
  }
  function create(name, { model = null, copyCurrent = false } = {}) {
    const data = copyCurrent ? exportProfile(state.value.current)?.data : null;
    const id = addProfile(name, { model, data });
    refresh();
    return id;
  }
  function duplicate(id, name) {
    const id2 = addProfile(name, { data: exportProfile(id)?.data });
    refresh();
    return id2;
  }
  function rename(id, name) {
    renameProfile(id, name);
    refresh();
  }
  function remove(id) {
    const ok = removeProfile(id);
    refresh();
    return ok;
  }
  async function download(id) {
    await flush();
    const f = exportProfile(id);
    if (!f) return;
    const safe = f.name.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 40) || 'profile';
    saveBlob(`zibrick-profile-${safe}.zibrick`, JSON.stringify(f), 'application/json');
  }
  /** Add a profile from a file's parsed JSON; returns its id (throws on a file that is not one). */
  function importFile(json, name) {
    if (!isProfileFile(json)) throw new Error('not a profile file');
    const data = { ...json.data };
    migrateProfile((k) => data[k], (k, v) => (data[k] = v)); // a file of an older version
    const id = addProfile(name ?? json.name ?? 'Profile', { data });
    refresh();
    return id;
  }

  return { available, list, current, switchTo, create, duplicate, rename, remove, download, importFile, isProfileFile };
});
