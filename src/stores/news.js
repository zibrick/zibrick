import { defineStore } from 'pinia';
import { reactive, ref } from 'vue';
import { minor, newer, versionOf } from '../lib/news.js';

// What the user has already seen: the version of the last "What's new", the version they started with
// (dots on new buttons only for features newer than that) and the dots they have tapped.
const KEY = 'webnxt.news';
const load = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? null;
  } catch {
    return null;
  }
};

export const useNewsStore = defineStore('news', () => {
  const current = minor(__APP_VERSION__);
  const saved = load();
  // someone who used the app before news existed: everything since 2.6 is new to them
  const state = reactive(saved ?? { seen: null, first: null, dots: [] });
  const open = ref(false);
  const save = () => localStorage.setItem(KEY, JSON.stringify(state));

  /** At start: firstRun — this is a new user (nothing to tell, no dots). Returns whether there is news. */
  function start(firstRun) {
    if (!state.seen) {
      state.seen = firstRun ? current : '2.6';
      state.first = firstRun ? current : '2.6';
      save();
    }
    return newer(current, state.seen);
  }
  function markSeen() {
    state.seen = current;
    save();
  }
  const dotShown = (id) => {
    const v = versionOf(id);
    return !!v && !!state.first && newer(v, state.first) && !state.dots.includes(id);
  };
  function dismiss(id) {
    if (state.dots.includes(id)) return;
    state.dots.push(id);
    save();
  }
  return { state, open, current, start, markSeen, dotShown, dismiss };
});
