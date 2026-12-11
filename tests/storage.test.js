// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  initStorage, loadValue, saveValue, flush, getProfiles, addProfile, selectProfile, removeProfile,
  exportProfile, profileValue, _resetStorage,
} from '../src/lib/storage.js';

// just enough IndexedDB for lib/storage.js: one database, one store, kept between "page loads"
function fakeIdb() {
  const data = new Map();
  const later = (fn) => setTimeout(fn, 0);
  const request = (fn) => {
    const req = {};
    later(() => {
      req.result = fn();
      req.onsuccess?.();
    });
    return req;
  };
  const db = {
    createObjectStore() {},
    transaction() {
      const tx = {
        objectStore: () => ({
          getAllKeys: () => request(() => [...data.keys()]),
          getAll: () => request(() => [...data.values()].map((v) => structuredClone(v))),
          put: (v, k) => data.set(k, structuredClone(v)),
          delete: (k) => data.delete(k),
        }),
      };
      later(() => later(() => tx.oncomplete?.()));
      return tx;
    },
  };
  return {
    data,
    open() {
      const req = {};
      later(() => {
        req.result = db;
        if (!data.size) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };
}

describe('storage and profiles', () => {
  beforeEach(() => {
    _resetStorage();
    localStorage.clear();
  });

  it('without IndexedDB everything stays in localStorage under the old keys', () => {
    saveValue('projects', { a: 1 });
    expect(localStorage.getItem('webnxt.projects')).toBe('{"a":1}');
    expect(loadValue('projects')).toEqual({ a: 1 });
    expect(getProfiles()).toBe(null);
  });

  it('the first start moves old data into the first profile; app-wide keys stay in localStorage', async () => {
    localStorage.setItem('webnxt.projects', JSON.stringify({ Square: { blocks: {} } }));
    localStorage.setItem('webnxt.connection', JSON.stringify({ model: 'technichub' }));
    localStorage.setItem('webnxt.theme', JSON.stringify({ accent: 'cyan' }));
    const idb = fakeIdb();
    expect(await initStorage({ idb, defaultName: 'Main' })).toBe(true);
    const { list, current } = getProfiles();
    expect(list).toEqual([{ id: current, name: 'Main' }]);
    expect(loadValue('projects')).toEqual({ Square: { blocks: {} } });
    expect(loadValue('theme')).toEqual({ accent: 'cyan' });
    expect(idb.data.get(`${current}:connection`)).toEqual({ model: 'technichub' });
    expect(localStorage.getItem('webnxt.projects')).not.toBe(null); // old copy kept
  });

  it('profiles keep their own data; a page load reads it back', async () => {
    const idb = fakeIdb();
    await initStorage({ idb, defaultName: 'Main' });
    const first = getProfiles().current;
    saveValue('projects', { Lift: 1 });
    saveValue('theme', { accent: 'lime' });
    const audi = addProfile('Audi', { model: 'technichub' });
    expect(profileValue(audi, 'connection')).toEqual({ model: 'technichub' });
    await selectProfile(audi);
    expect(loadValue('projects')).toBe(undefined);
    saveValue('projects', { Drive: 2 });
    await flush();

    _resetStorage(); // "reload"
    await initStorage({ idb });
    expect(getProfiles().current).toBe(audi);
    expect(loadValue('projects')).toEqual({ Drive: 2 });
    expect(loadValue('theme')).toEqual({ accent: 'lime' }); // app-wide
    expect(profileValue(first, 'projects')).toEqual({ Lift: 1 });

    // a copy from a file, then delete the first profile (not the current one)
    const file = exportProfile(first);
    expect(file).toMatchObject({ zibrick: 'profile', name: 'Main', data: { projects: { Lift: 1 } } });
    const copy = addProfile('Main 2', { data: file.data });
    expect(profileValue(copy, 'projects')).toEqual({ Lift: 1 });
    expect(removeProfile(audi)).toBe(false); // current
    expect(removeProfile(first)).toBe(true);
    await flush();
    expect(idb.data.has(`${first}:projects`)).toBe(false);
    expect(getProfiles().list.map((p) => p.name)).toEqual(['Audi', 'Main 2']);
  });

  it('a saved reactive-like object is copied, not kept by reference', async () => {
    await initStorage({ idb: fakeIdb() });
    const obj = { a: 1 };
    saveValue('controls', obj);
    obj.a = 2;
    expect(loadValue('controls')).toEqual({ a: 1 });
  });
});
