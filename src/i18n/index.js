// Internationalization.
//
// English is the source language and the fallback. To add a language:
//   1. copy src/i18n/en/ to src/i18n/<code>/ and translate both files
//      (index.js: interface, blockly.js: block labels)
//   2. add an entry to LANGUAGES below
// tests/i18n.test.js checks that every language has exactly the keys English has.
import { reactive } from 'vue';
import { createI18n } from 'vue-i18n';
import { loadCustom, saveCustom, customCode } from './custom.js';
import en from './en/index.js';

export const LANGUAGES = reactive({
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
  uk: {
    name: 'Українська',
    speech: 'uk-UA',
    messages: async () => (await import('./uk/index.js')).default,
    blockly: () => import('./uk/blockly.js'),
    blocklyCore: () => import('blockly/msg/uk'),
    quasar: () => import('quasar/lang/uk'),
  },
  pl: {
    name: 'Polski',
    speech: 'pl-PL',
    messages: async () => (await import('./pl/index.js')).default,
    blockly: () => import('./pl/blockly.js'),
    blocklyCore: () => import('blockly/msg/pl'),
    quasar: () => import('quasar/lang/pl'),
  },
  de: {
    name: 'Deutsch',
    speech: 'de-DE',
    messages: async () => (await import('./de/index.js')).default,
    blockly: () => import('./de/blockly.js'),
    blocklyCore: () => import('blockly/msg/de'),
    quasar: () => import('quasar/lang/de-DE'),
  },
  es: {
    name: 'Español',
    speech: 'es-ES',
    messages: async () => (await import('./es/index.js')).default,
    blockly: () => import('./es/blockly.js'),
    blocklyCore: () => import('blockly/msg/es'),
    quasar: () => import('quasar/lang/es'),
  },
});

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

// Polish: 1 | 2–4 (not 12–14) | the rest (also 21, 31…)
function polishPlural(n, choices) {
  if (choices < 3) return n === 1 ? 0 : 1;
  const n10 = n % 10, n100 = n % 100;
  if (n === 1) return 0;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return 1;
  return 2;
}
// Czech, Slovak: 1 | 2–4 | the rest
const czechPlural = (n, choices) => (choices < 3 ? (n === 1 ? 0 : 1) : n === 1 ? 0 : n >= 2 && n <= 4 ? 1 : 2);
const PLURALS = { ru: slavicPlural, uk: slavicPlural, be: slavicPlural, sr: slavicPlural, hr: slavicPlural, bs: slavicPlural, pl: polishPlural, cs: czechPlural, sk: czechPlural, lt: lithuanianPlural };
const pluralRules = { ru: slavicPlural, lt: lithuanianPlural, uk: slavicPlural, pl: polishPlural };

// Blockly's own texts (if, repeat, +…) for languages users may translate into; others get English
const BLOCKLY_CORE = {
  de: () => import('blockly/msg/de'), es: () => import('blockly/msg/es'), fr: () => import('blockly/msg/fr'), it: () => import('blockly/msg/it'),
  pl: () => import('blockly/msg/pl'), uk: () => import('blockly/msg/uk'), pt: () => import('blockly/msg/pt'), 'pt-br': () => import('blockly/msg/pt-br'),
  nl: () => import('blockly/msg/nl'), lv: () => import('blockly/msg/lv'), et: () => import('blockly/msg/et'), cs: () => import('blockly/msg/cs'),
  sk: () => import('blockly/msg/sk'), be: () => import('blockly/msg/be'), tr: () => import('blockly/msg/tr'),
};

/** Add (or replace) a user's translation in the language list. */
export function registerCustom(c) {
  const code = customCode(c.lang);
  const base = c.lang.toLowerCase();
  LANGUAGES[code] = {
    name: c.name,
    speech: c.lang,
    html: c.lang,
    custom: true,
    keys: c.keys,
    messages: async () => c.messages,
    blockly: async () => ({ default: { ...(await import('./en/blockly.js')).default, ...c.blockly } }),
    blocklyCore: BLOCKLY_CORE[base] ?? BLOCKLY_CORE[base.split('-')[0]] ?? (() => import('blockly/msg/en')),
    quasar: () => import('quasar/lang/en-US'),
  };
  const rule = PLURALS[base.split('-')[0]];
  if (rule) pluralRules[code] = rule;
  if (i18n?.global.availableLocales.includes(code)) i18n.global.setLocaleMessage(code, c.messages);
  return code;
}

/** Keep a user's translation in this browser and show it in the list; returns its language code. */
export function addCustomLanguage(c) {
  const all = loadCustom();
  all[c.lang] = c;
  saveCustom(all);
  return registerCustom(c);
}

export async function removeCustomLanguage(code) {
  const all = loadCustom();
  const lang = Object.keys(all).find((l) => customCode(l) === code);
  if (lang) delete all[lang];
  saveCustom(all);
  if (locale() === code) await setLanguage('en');
  delete LANGUAGES[code];
}

const STORAGE_KEY = 'webnxt.lang';

export const i18n = createI18n({
  legacy: false,
  globalInjection: true,
  locale: 'en',
  fallbackLocale: 'en',
  messages: { en },
  // Russian (and other Slavic) plurals: '{n} файл | {n} файла | {n} файлов'
  pluralRules, // the same object: user translations add their rule to it later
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

for (const c of Object.values(loadCustom())) {
  try {
    registerCustom(c);
  } catch {
    // a broken saved translation: skip it
  }
}

export function detectLanguage() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved && LANGUAGES[saved]) return saved;
  for (const l of navigator.languages ?? [navigator.language]) {
    const code = l?.slice(0, 2).toLowerCase();
    if (LANGUAGES[code]) return code;
  }
  return 'en';
}

// resolves once the first language is loaded: code that runs before the app boot finishes
// (the service worker's "new version" notice) waits for it, so it doesn't speak English
let languageSet;
export const languageReady = new Promise((resolve) => (languageSet = resolve));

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
  document.documentElement.lang = lang.html ?? code;
  if (remember) localStorage.setItem(STORAGE_KEY, code);
  languageSet();
}
