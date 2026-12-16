// Translations made by users: a JSON file ("Download a file to translate" → translate the texts in
// any editor → "Load a translation") kept in this browser and listed with the built-in languages.
//
// File: { zibrick: 'translation', lang: 'de', name: 'Deutsch', base: 'en',
//         messages: { …the interface, the same keys as src/i18n/en/index.js… },
//         blockly: { NXT_…: '…block labels…', and any Blockly core key } }
// Only keys English has are taken, only strings; HTML is reduced to the few tags the English text
// itself uses (some help texts are shown as HTML). What is missing stays English.
import en from './en/index.js';

const KEY = 'webnxt.customLangs';
export const MAX_TRANSLATION_BYTES = 2 * 1024 * 1024;
const PLAIN_TAGS = new Set(['<b>', '</b>', '<i>', '</i>', '<code>', '</code>', '<br />', '<br>', '<br/>', '</a>']);

/** `u-de`: custom languages have their own codes, so they never clash with built-in ones. */
export const customCode = (lang) => 'u-' + lang;

function cleanValue(v, enValue) {
  // a link is allowed only exactly as English has it on the same key
  const links = new Set((typeof enValue === 'string' && enValue.match(/<a [^>]*>/g)) || []);
  return v.slice(0, 4000).replace(/<[^>]*>?/g, (tag) => (PLAIN_TAGS.has(tag) || links.has(tag) ? tag : tag.replace(/</g, '&lt;')));
}

/** The keys of `ref` (English) that `src` has as non-empty strings; counts them in `n`. */
function cleanTree(src, ref, n) {
  const out = {};
  if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
  for (const [k, rv] of Object.entries(ref)) {
    if (!Object.hasOwn(src, k)) continue;
    const v = src[k];
    if (rv && typeof rv === 'object') {
      const sub = cleanTree(v, rv, n);
      if (Object.keys(sub).length) out[k] = sub;
    } else if (typeof v === 'string' && v.trim()) {
      out[k] = cleanValue(v, rv);
      n.count++;
    }
  }
  return out;
}

const countKeys = (o) => Object.values(o).reduce((s, v) => s + (v && typeof v === 'object' ? countKeys(v) : 1), 0);
export const TOTAL_KEYS = countKeys(en);

/** A translation file → { lang, name, messages, blockly, keys } or throws with a short reason. */
export function parseTranslation(json) {
  if (!json || typeof json !== 'object' || json.zibrick !== 'translation') throw new Error('not a ZiBrick translation file');
  const lang = String(json.lang ?? '').trim();
  if (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(lang)) throw new Error('"lang" must be a language code like "de" or "pt-BR"');
  const name = String(json.name ?? '').trim().slice(0, 40) || lang;
  const n = { count: 0 };
  const messages = cleanTree(json.messages, en, n);
  const blockly = {};
  if (json.blockly && typeof json.blockly === 'object')
    for (const [k, v] of Object.entries(json.blockly)) if (/^[A-Z][A-Z0-9_]*$/.test(k) && typeof v === 'string' && v.trim()) blockly[k] = v.slice(0, 400);
  if (!n.count && !Object.keys(blockly).length) throw new Error('nothing translated');
  return { lang, name, messages, blockly, keys: n.count };
}

export function loadCustom() {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || '{}');
    return all && typeof all === 'object' ? all : {};
  } catch {
    return {};
  }
}
export function saveCustom(all) {
  localStorage.setItem(KEY, JSON.stringify(all));
}

/** A file to translate: every text of the base language (and its block labels). */
export function translationTemplate({ base, messages, blockly, lang = '', name = '' }) {
  return {
    zibrick: 'translation',
    about:
      'Translate the texts on the right side of each line. Keep the keys (left side), words in {curly brackets} and the | signs (they separate plural forms). Set "lang" to your language code (de, uk, pt-BR…) and "name" to its name in that language. Then: ZiBrick → ⋮ → My translation → Load.',
    lang,
    name,
    base,
    messages,
    blockly,
  };
}
