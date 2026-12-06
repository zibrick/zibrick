// Internationalization.
//
// English is the source language and the fallback. To add a language:
//   1. copy src/i18n/en/ to src/i18n/<code>/ and translate both files
//      (index.js: interface, blockly.js: block labels)
//   2. add an entry to LANGUAGES below
// tests/i18n.test.js checks that every language has exactly the keys English has.
import { createI18n } from 'vue-i18n';
import en from './en/index.js';

export const LANGUAGES = {
  en: {
    name: 'English',
    speech: 'en-US',
    messages: async () => en,
    blockly: () => import('./en/blockly.js'),
    blocklyCore: () => import('blockly/msg/en'),
    quasar: () => import('quasar/lang/en-US'),
  },
  ru: {
    name: 'Русский',
    speech: 'ru-RU',
    messages: async () => (await import('./ru/index.js')).default,
    blockly: () => import('./ru/blockly.js'),
    blocklyCore: () => import('blockly/msg/ru'),
    quasar: () => import('quasar/lang/ru'),
  },
  lt: {
    name: 'Lietuvių',
    speech: 'lt-LT',
    messages: async () => (await import('./lt/index.js')).default,
    blockly: () => import('./lt/blockly.js'),
    blocklyCore: () => import('blockly/msg/lt'),
    quasar: () => import('quasar/lang/lt'),
  },
};

function slavicPlural(n, choices) {
  if (choices < 3) return n === 1 ? 0 : 1;
  const n10 = n % 10, n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return 0;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return 1;
  return 2;
}

// Lithuanian: '{n} įvykis | {n} įvykiai | {n} įvykių' (1, 21…; 2–9, 22…; 0, 10–20…)
function lithuanianPlural(n, choices) {
  if (choices < 3) return n === 1 ? 0 : 1;
  const n10 = n % 10, n100 = n % 100;
  if (n10 === 1 && (n100 < 11 || n100 > 19)) return 0;
  if (n10 >= 2 && (n100 < 11 || n100 > 19)) return 1;
  return 2;
}

const STORAGE_KEY = 'webnxt.lang';

export const i18n = createI18n({
  legacy: false,
  globalInjection: true,
  locale: 'en',
  fallbackLocale: 'en',
  messages: { en },
  // Russian (and other Slavic) plurals: '{n} файл | {n} файла | {n} файлов'
  pluralRules: { ru: slavicPlural, lt: lithuanianPlural },
  // a few help texts contain <b>/<code>; messages are ours and static (no user input)
  warnHtmlMessage: false,
  missingWarn: false,
  fallbackWarn: false,
});

/** Translate outside components (stores, lib code). */
export const t = (...args) => i18n.global.t(...args);

/** Translate if `text` is a known key, otherwise return it unchanged (for registries that accept either). */
export const tr = (text) => (text && i18n.global.te(text) ? i18n.global.t(text) : text);

export const locale = () => i18n.global.locale.value;

/** Language for speech synthesis, e.g. 'ru-RU'. */
export const speechLang = () => LANGUAGES[locale()]?.speech ?? 'en-US';

export function detectLanguage() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved && LANGUAGES[saved]) return saved;
  for (const l of navigator.languages ?? [navigator.language]) {
    const code = l?.slice(0, 2).toLowerCase();
    if (LANGUAGES[code]) return code;
  }
  return 'en';
}

export async function setLanguage(code, { remember = true } = {}) {
  const lang = LANGUAGES[code] ?? LANGUAGES.en;
  if (!i18n.global.availableLocales.includes(code)) {
    i18n.global.setLocaleMessage(code, await lang.messages());
  }
  const [{ Lang, Notify }, q] = await Promise.all([import('quasar'), lang.quasar()]);
  Lang.set(q.default);
  i18n.global.locale.value = code;
  // every pop-up notification can be closed at once, so it never covers the buttons underneath
  // (a notification with its own buttons, like "Update", brings its own "Later")
  Notify.setDefaults({
    position: 'top',
    actions: [{ icon: 'close', round: true, dense: true, color: 'white', 'aria-label': i18n.global.t('common.close') }],
  });
  document.documentElement.lang = code;
  if (remember) localStorage.setItem(STORAGE_KEY, code);
}
