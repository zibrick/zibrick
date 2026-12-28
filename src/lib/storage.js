// Saved data: programs, remotes and settings, in profiles.
//
// A profile is one set of everything a person or a build needs: the model of the kit, the robot,
// the programs, the remotes, the sensors… ("Audi", "NXT", "Train", or one per child).
// App-wide preferences (theme, language, cookies) are not in profiles and stay in localStorage,
// where the start screen reads them before any script loads.
//
// Profile data lives in IndexedDB (room for many programs; localStorage has ~5 MB per site).
// initStorage() reads it all into memory once at start, so reads are synchronous; writes go to
// memory at once and to the database shortly after. Without IndexedDB (or before initStorage,
// as in tests) everything falls back to localStorage under the old keys — nothing is lost.
//
// Keys in the database: 'profiles' → { list: [{ id, name }], current }, and '<profile id>:<key>'.
// The first start moves the old localStorage data (webnxt.<key>) into the first profile and
// leaves the old copy in place.

export const LEGACY_PREFIX = 'webnxt.';
const DB_NAME = 'zibrick';
const STORE = 'kv';
const WRITE_DELAY = 150;

/** Keys that belong to a profile; everything else stays in localStorage for all profiles. */
export const PROFILE_KEYS = [
  'connection', 'drive', 'sensors', 'kit', 'program', 'projects', 'project.current', 'controls',
  'macros', 'missions', 'match', 'mailbox', 'irRemote', 'legoRemote', 'tiltControllers', 'lejos', 'backup',
  'fleet', // the robots of the profile (stores/fleet.js)
  'rcxTools', // RCX range, switch-off time, last message (components/RcxToolsCard.vue)
  'kid', // kids mode (stores/kid.js): one profile per child
  'simField', // the user's simulator field (stores/simField.js)
  'version', // of the profile's data (lib/migrations.js)
];
// a robot's own key ('drive@2', stores/robotSlot.js) belongs where its base key does
export const isProfileKey = (key) => PROFILE_KEYS.includes(key.replace(/@\d+$/, ''));

let db = null; // null: localStorage only
const cache = new Map(); // database key → value
const dirty = new Map(); // database key → value, or undefined to delete
let flushTimer = null;
let profiles = null; // { list, current }

const reqP = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

function openDb(idb) {
  const req = idb.open(DB_NAME, 1);
  req.onupgradeneeded = () => req.result.createObjectStore(STORE);
  return reqP(req);
}

function lsGet(key) {
  try {
    const raw = localStorage.getItem(LEGACY_PREFIX + key);
    return raw == null ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export const newProfileId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * Open the database and read it into memory; move old data in on the first start.
 * `idb` is injectable for tests. Returns false if IndexedDB can't be used.
 */
export async function initStorage({ idb = globalThis.indexedDB, defaultName = 'Main' } = {}) {
  if (!idb) return false;
  try {
    db = await openDb(idb);
    const tx = db.transaction(STORE, 'readonly');
    const store = tx.objectStore(STORE);
    const [keys, values] = await Promise.all([reqP(store.getAllKeys()), reqP(store.getAll())]);
    keys.forEach((k, i) => cache.set(k, values[i]));
  } catch {
    db = null;
    return false;
  }
  profiles = cache.get('profiles') ?? null;
  if (!profiles?.list?.length) {
    // first start: the data so far becomes the first profile
    const id = newProfileId();
    profiles = { list: [{ id, name: defaultName }], current: id };
    for (const key of PROFILE_KEYS) {
      const v = lsGet(key);
      if (v !== undefined) write(`${id}:${key}`, v);
    }
    write('profiles', profiles);
    await flush();
  }
  if (!profiles.list.some((p) => p.id === profiles.current)) profiles.current = profiles.list[0].id;
  return true;
}

function write(dbKey, value) {
  // a plain copy: a reactive object would change in the cache behind our back
  if (value !== undefined) value = JSON.parse(JSON.stringify(value));
  if (value === undefined) cache.delete(dbKey);
  else cache.set(dbKey, value);
  dirty.set(dbKey, value);
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, WRITE_DELAY);
}

/** Write what is waiting now (also called before a reload). */
export async function flush() {
  clearTimeout(flushTimer);
  if (!db || !dirty.size) return;
  const batch = [...dirty];
  dirty.clear();
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  for (const [k, v] of batch) {
    if (v === undefined) store.delete(k);
    else store.put(v, k);
  }
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
if (typeof window !== 'undefined') {
  // the page goes away (reload, closing the tab): don't lose the last change
  window.addEventListener('pagehide', () => flush().catch(() => {}));
  document.addEventListener('visibilitychange', () => document.hidden && flush().catch(() => {}));
}

export const usingDatabase = () => !!db;

/** A saved value: the current profile's for profile keys, else app-wide. */
export function loadValue(key) {
  if (db && isProfileKey(key)) return cache.get(`${profiles.current}:${key}`);
  return lsGet(key);
}

export function saveValue(key, value) {
  if (db && isProfileKey(key)) return write(`${profiles.current}:${key}`, value);
  try {
    localStorage.setItem(LEGACY_PREFIX + key, JSON.stringify(value));
  } catch {
    // full or blocked: the value stays in memory for this visit
  }
}

// ---- profiles

/** { list: [{ id, name }], current } — null without the database (one implicit profile). */
export const getProfiles = () => (profiles ? { list: profiles.list.map((p) => ({ ...p })), current: profiles.current } : null);

/** The keys a profile has saved (with the robots' own keys, 'drive@2'). */
function profileKeysOf(id) {
  const prefix = `${id}:`;
  return [...cache.keys()].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
}

/** A value of another profile (e.g. which model it is for). */
export const profileValue = (id, key) => cache.get(`${id}:${key}`);

/** Everything a profile has, for a file. */
export function exportProfile(id) {
  const p = profiles?.list.find((x) => x.id === id);
  if (!p) return null;
  const data = {};
  for (const key of profileKeysOf(id)) data[key] = cache.get(`${id}:${key}`);
  return { zibrick: 'profile', version: 1, name: p.name, data };
}

export const isProfileFile = (f) => !!f && f.zibrick === 'profile' && typeof f.data === 'object' && f.data !== null;

/** A new profile: empty, for a model, or with the data of a file / another profile. Returns its id. */
export function addProfile(name, { model = null, data = null } = {}) {
  const id = newProfileId();
  profiles.list.push({ id, name: String(name).slice(0, 40) || id });
  for (const [key, v] of Object.entries(data ?? {})) if (isProfileKey(key) && v !== undefined) write(`${id}:${key}`, v);
  if (model) write(`${id}:connection`, { ...(data?.connection ?? {}), model });
  write('profiles', profiles);
  return id;
}

export function renameProfile(id, name) {
  const p = profiles.list.find((x) => x.id === id);
  if (!p || !String(name).trim()) return;
  p.name = String(name).trim().slice(0, 40);
  write('profiles', profiles);
}

/** Delete a profile and its data (not the last one, not the current one). */
export function removeProfile(id) {
  if (profiles.list.length < 2 || id === profiles.current) return false;
  profiles.list = profiles.list.filter((p) => p.id !== id);
  for (const key of profileKeysOf(id)) write(`${id}:${key}`, undefined);
  write('profiles', profiles);
  return true;
}

/** Make another profile current; the page then reloads so every store starts from its data. */
export async function selectProfile(id) {
  if (!profiles.list.some((p) => p.id === id)) return;
  profiles.current = id;
  write('profiles', profiles);
  await flush();
}

/** For tests: forget everything in memory. */
export function _resetStorage() {
  db = null;
  cache.clear();
  dirty.clear();
  profiles = null;
  clearTimeout(flushTimer);
}
