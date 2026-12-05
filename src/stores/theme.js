import { defineStore } from 'pinia';
import { computed, watch } from 'vue';
import { Dark } from 'quasar';
import { persistedReactive } from '@/composables/persisted.js';
import { ACCENTS, DEFAULT_ACCENT, accentColor, applyTheme } from '@/lib/theme.js';

/** Accent color and light/dark choice. The neon look is dark by default. */
export const useThemeStore = defineStore('theme', () => {
  const settings = persistedReactive('theme', { accent: DEFAULT_ACCENT, dark: legacyDark() });

  const dark = computed(() => Dark.isActive);
  const accent = computed(() => accentColor(settings.accent, dark.value));

  function setAccent(id) {
    if (id in ACCENTS) settings.accent = id;
  }
  function toggleDark() {
    settings.dark = !Dark.isActive;
    Dark.set(settings.dark);
  }

  Dark.set(settings.dark ?? true);
  watch([() => settings.accent, dark], () => applyTheme(settings.accent, dark.value), { immediate: true });

  return { settings, dark, accent, accents: Object.keys(ACCENTS), setAccent, toggleDark };
});

// the light/dark choice used to be saved with the layout's settings
function legacyDark() {
  try {
    const v = JSON.parse(localStorage.getItem('webnxt.ui'))?.dark;
    return typeof v === 'boolean' ? v : null;
  } catch {
    return null;
  }
}
