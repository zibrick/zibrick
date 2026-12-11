import { reactive, ref, watch } from 'vue';
import { loadValue, saveValue } from '@/lib/storage.js';

// Where values go (the current profile or app-wide) is decided in lib/storage.js by the key.

/** Reactive object that is saved. New default keys are merged in. */
export function persistedReactive(key, defaults) {
  const saved = loadValue(key);
  const state = reactive({ ...defaults, ...(saved && typeof saved === 'object' ? structuredClone(saved) : {}) });
  watch(state, (v) => saveValue(key, v), { deep: true });
  return state;
}

/** Ref that is saved. */
export function persistedRef(key, initial) {
  const saved = loadValue(key);
  const r = ref(saved === undefined ? initial : structuredClone(saved));
  watch(r, (v) => saveValue(key, v), { deep: true });
  return r;
}
