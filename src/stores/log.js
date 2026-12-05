import { defineStore } from 'pinia';
import { ref } from 'vue';

export const useLogStore = defineStore('log', () => {
  const entries = ref([]);

  function add(text, level = 'info') {
    entries.value.unshift({ t: new Date(), text, level });
    if (entries.value.length > 500) entries.value.length = 500;
    if (level === 'error') console.error(text);
  }

  const info = (t) => add(t, 'info');
  const warn = (t) => add(t, 'warn');
  const error = (t) => add(t, 'error');
  const clear = () => (entries.value = []);

  return { entries, add, info, warn, error, clear };
});
