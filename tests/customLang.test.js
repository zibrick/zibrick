// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { parseTranslation, TOTAL_KEYS, translationTemplate } from '../src/i18n/custom.js';
import en from '../src/i18n/en/index.js';

describe('user translations', () => {
  const file = (over = {}) => ({ zibrick: 'translation', lang: 'de', name: 'Deutsch', messages: { app: { language: 'Sprache' } }, ...over });

  it('takes only the keys English has, only strings', () => {
    const c = parseTranslation(file({ messages: { app: { language: 'Sprache', made: 'up' }, nope: { x: 'y' }, translate: { title: 5 } } }));
    expect(c.messages).toEqual({ app: { language: 'Sprache' } });
    expect(c.keys).toBe(1);
    expect(TOTAL_KEYS).toBeGreaterThan(900);
  });

  it('defuses HTML except the tags English uses on that key', () => {
    const key = Object.entries(en.help).find(([, v]) => typeof v === 'string' && v.includes('<a href'))[0];
    const link = en.help[key].match(/<a [^>]*>/)[0];
    const c = parseTranslation(file({ messages: { help: { [key]: `<b>x</b> ${link}ok</a> <img src=x onerror=alert(1)> <a href="https://evil.example">e</a>` } } }));
    const v = c.messages.help[key];
    expect(v).toContain('<b>x</b>');
    expect(v).toContain(link);
    expect(v).not.toContain('<img');
    expect(v).not.toContain('<a href="https://evil');
  });

  it('refuses other files and bad language codes', () => {
    expect(() => parseTranslation({ zibrick: 'backup' })).toThrow();
    expect(() => parseTranslation(file({ lang: '../x' }))).toThrow();
    expect(() => parseTranslation(file({ messages: {} }))).toThrow();
    expect(parseTranslation(file({ lang: 'pt-BR' })).lang).toBe('pt-BR');
  });

  it('keeps block labels by their Blockly key', () => {
    const c = parseTranslation(file({ blockly: { NXT_STOP: 'Stopp', 'bad key': 'x', CONTROLS_REPEAT_TITLE: 'wiederhole %1 mal' } }));
    expect(c.blockly).toEqual({ NXT_STOP: 'Stopp', CONTROLS_REPEAT_TITLE: 'wiederhole %1 mal' });
  });

  it('a downloaded template loads back as a full translation', () => {
    const tpl = translationTemplate({ base: 'en', messages: en, blockly: {}, lang: 'de', name: 'Deutsch' });
    expect(parseTranslation(JSON.parse(JSON.stringify(tpl))).keys).toBe(TOTAL_KEYS);
  });
});

describe('user translations in the language list', () => {
  beforeEach(() => localStorage.clear());
  it('registers, switches to and removes a translation with its plural rule', async () => {
    const { addCustomLanguage, removeCustomLanguage, setLanguage, LANGUAGES, i18n, t } = await import('../src/i18n/index.js');
    const code = addCustomLanguage(parseTranslation({ zibrick: 'translation', lang: 'uk', name: 'Українська', messages: { app: { language: 'Мова' }, files: { bytes: '{v} Б' } } }));
    expect(code).toBe('u-uk');
    expect(LANGUAGES[code].name).toBe('Українська');
    await setLanguage(code);
    expect(t('app.language')).toBe('Мова');
    expect(t('common.close')).toBe(i18n.global.t('common.close', {}, { locale: 'en' })); // missing → English
    expect(JSON.parse(localStorage.getItem('webnxt.customLangs')).uk.name).toBe('Українська');
    await removeCustomLanguage(code);
    expect(LANGUAGES[code]).toBeUndefined();
    expect(i18n.global.locale.value).toBe('en');
  });
});
