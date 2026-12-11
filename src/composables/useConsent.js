import { computed, ref } from 'vue';
import { persistedRef } from './persisted.js';

// Cookie consent for analytics (Google Consent Mode v2). The default "denied" state is set
// in index.html before Tag Manager loads; it reads the same key ('webnxt.consent', JSON string).
const choice = persistedRef('consent', null); // null = not asked yet, 'granted' | 'denied'
const open = ref(false); // reopened from the menu
/** The Android app (index.html sets window.zibrickApp) loads no analytics: nothing to ask. */
export const inApp = typeof window !== 'undefined' && !!window.zibrickApp;

export function useConsent() {
  function choose(value) {
    choice.value = value;
    open.value = false;
    window.gtag?.('consent', 'update', { analytics_storage: value });
  }
  return {
    choice,
    visible: computed(() => !inApp && (choice.value == null || open.value)),
    asks: !inApp,
    choose,
    reopen: () => (open.value = true),
  };
}
