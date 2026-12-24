// Kids mode: for the youngest, who don't read yet. Only driving, tile programs and the brick
// stay; settings, the ⋮ menu and the editors with words hide. Leaving takes holding the lock in
// the header and a sum a grown-up solves (components/KidLock.vue). Per profile: one child each.
import { defineStore } from 'pinia';
import { computed } from 'vue';
import { persistedReactive } from '@/composables/persisted.js';
import { useProgramStore } from './program.js';

/** The tabs kids mode keeps (the model may not have all of them). */
export const KID_TABS = ['drive', 'blocks', 'brick'];

export const useKidStore = defineStore('kid', () => {
  const settings = persistedReactive('kid', { on: false, editor: null });
  const on = computed(() => settings.on);

  function enter() {
    const program = useProgramStore();
    // tiles only; the editor of before comes back on leaving
    settings.editor = program.settings.editor;
    program.settings.editor = 'tiles';
    settings.on = true;
  }
  function exit() {
    const program = useProgramStore();
    if (settings.editor) program.settings.editor = settings.editor;
    settings.editor = null;
    settings.on = false;
  }
  return { settings, on, enter, exit };
});
