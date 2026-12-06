// Every language must have exactly the keys English has, and the same
// {placeholders} / %N block inputs, so a translation can't silently break the UI.
import { describe, test, expect } from 'vitest';
import { LANGUAGES, i18n, t, setLanguage } from '../src/i18n/index.js';
import en from '../src/i18n/en/index.js';
import enBlockly from '../src/i18n/en/blockly.js';

const flatten = (obj, prefix = '') =>
  Object.entries(obj).flatMap(([k, v]) => (typeof v === 'object' ? flatten(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v]]));
const placeholders = (s) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
const inputs = (s) => [...s.matchAll(/%\d/g)].map((m) => m[0]).sort();

const enFlat = Object.fromEntries(flatten(en));

describe.each(Object.keys(LANGUAGES).filter((c) => c !== 'en'))('language %s', (code) => {
  test('interface: same keys and placeholders as English', async () => {
    const msgs = Object.fromEntries(flatten(await LANGUAGES[code].messages()));
    expect(Object.keys(msgs).sort()).toEqual(Object.keys(enFlat).sort());
    for (const [k, v] of Object.entries(enFlat)) {
      expect(placeholders(msgs[k]), k).toEqual(placeholders(v));
      expect(msgs[k].trim(), k).not.toBe('');
    }
  });

  test('blocks: same keys and inputs as English', async () => {
    const msgs = (await LANGUAGES[code].blockly()).default;
    expect(Object.keys(msgs).sort()).toEqual(Object.keys(enBlockly).sort());
    for (const [k, v] of Object.entries(enBlockly)) expect(inputs(msgs[k]), k).toEqual(inputs(v));
  });
});

describe('runtime', () => {
  test('English by default, Russian plurals', async () => {
    expect(t('tabs.drive')).toBe('Drive');
    expect(t('macro.events', 1)).toBe('1 event');
    expect(t('macro.events', 5)).toBe('5 events');
    i18n.global.setLocaleMessage('ru', await LANGUAGES.ru.messages());
    i18n.global.locale.value = 'ru';
    expect(t('tabs.drive')).toBe('Езда');
    expect([1, 3, 5, 11, 21, 22].map((n) => t('macro.events', n))).toEqual([
      '1 событие', '3 события', '5 событий', '11 событий', '21 событие', '22 события',
    ]);
    i18n.global.locale.value = 'en';
  });

  test('Lithuanian plurals', async () => {
    const lt = await LANGUAGES.lt.messages();
    const [one, few, many] = lt.macro.events.split(' | ').map((f) => f.replace('{n} ', ''));
    i18n.global.setLocaleMessage('lt', lt);
    i18n.global.locale.value = 'lt';
    expect([1, 2, 9, 10, 11, 15, 20, 21, 22].map((n) => t('macro.events', n))).toEqual(
      [`1 ${one}`, `2 ${few}`, `9 ${few}`, `10 ${many}`, `11 ${many}`, `15 ${many}`, `20 ${many}`, `21 ${one}`, `22 ${few}`],
    );
    i18n.global.locale.value = 'en';
  });

  test('every message compiles', async () => {
    for (const code of Object.keys(LANGUAGES)) {
      i18n.global.setLocaleMessage(code, await LANGUAGES[code].messages());
      i18n.global.locale.value = code;
      for (const k of Object.keys(enFlat)) expect(() => t(k, { n: 1, v: 1 }), `${code}:${k}`).not.toThrow();
    }
    i18n.global.locale.value = 'en';
  });
});

describe('icons mode', () => {
  test('overrides only known block keys, with the same inputs', async () => {
    const icons = (await import('../src/i18n/icons.js')).default;
    for (const [k, v] of Object.entries(icons)) {
      if (!k.startsWith('NXT_')) continue; // standard Blockly messages
      expect(enBlockly, k).toHaveProperty(k);
      expect(inputs(v), k).toEqual(inputs(enBlockly[k]));
    }
  });
});
