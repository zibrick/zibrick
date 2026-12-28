// The user's own simulator field (lib/fieldMap.js), one per profile: the simulator drives on it
// (WORLD.field), the field editor changes it, a file or a link brings one.
import { defineStore } from 'pinia';
import { watch } from 'vue';
import { WORLD, FIELD_ROBOTS } from '@/lib/simulator.js';
import { normField, isEmptyField } from '@/lib/fieldMap.js';
import { packJson, unpackJson } from '@/lib/share.js';
import { persistedReactive } from '@/composables/persisted.js';

export const FIELD_PARAM = 'field';

export const useSimFieldStore = defineStore('simField', () => {
  const saved = persistedReactive('simField', { field: null });
  saved.field = normField(saved.field);

  watch(
    () => saved.field,
    (f) => {
      WORLD.field = f && !isEmptyField(f) ? f : null;
      FIELD_ROBOTS.get(1)?.onchange?.();
    },
    { immediate: true, deep: true },
  );

  /** A new field (null = the standard one); robot 1 goes to its start. */
  function set(field) {
    saved.field = field ? normField(field) : null;
    WORLD.field = saved.field && !isEmptyField(saved.field) ? saved.field : null; // now, not after the watcher
    FIELD_ROBOTS.get(1)?.reset();
  }

  /** The field as a file. */
  const fileOf = () => JSON.stringify({ zibrick: 'field', ...(saved.field ?? normField({ v: 1, oval: true })) });
  /** A file → field, or null if it isn't one. */
  function parseFile(text) {
    try {
      const obj = JSON.parse(text);
      return obj?.zibrick === 'field' ? normField(obj) : null;
    } catch {
      return null;
    }
  }

  /** The link that opens the simulator with this field. */
  async function link(base = location.origin + location.pathname) {
    return `${base}#/drive?sim&${FIELD_PARAM}=${await packJson(saved.field ?? { v: 1, oval: true })}`;
  }
  /** A link's code → field (throws on a broken one). */
  async function fromCode(code) {
    const f = normField(await unpackJson(code, 256 * 1024));
    if (!f) throw new Error('not a ZiBrick field');
    return f;
  }

  return { saved, set, fileOf, parseFile, link, fromCode };
});
