import { reactive, ref, watch } from 'vue';

// The project used to be called WebNXT; the prefix stays so saved programs and settings survive.
const PREFIX = 'webnxt.';

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/** Reactive object saved to localStorage. New default keys are merged in. */
export function persistedReactive(key, defaults) {
  const state = reactive({ ...defaults, ...load(key, {}) });
  watch(state, (v) => localStorage.setItem(PREFIX + key, JSON.stringify(v)), { deep: true });
  return state;
}

/** Ref saved to localStorage. */
export function persistedRef(key, initial) {
  const r = ref(load(key, initial));
  watch(r, (v) => localStorage.setItem(PREFIX + key, JSON.stringify(v)), { deep: true });
  return r;
}
