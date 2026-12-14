// Puts the logo (src/lib/logo.js) into the static pages that can't import it: the app's splash
// (index.html) and the site (header, carousel preloader, link preview cards).
// node scripts/sync-logo.mjs   — then rebuild the site (python3 tools/build.py in zibrick-site)
// Each place is marked <!-- logo:NAME --> … <!-- /logo --> and gets a whole <svg>.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { logoSvg } from '../src/lib/logo.js';

const site = new URL('../../zibrick-site/', import.meta.url);
const app = new URL('../', import.meta.url);
const PLACES = {
  splash: { bg: '#07070c', cls: 'splash-logo' }, // app splash and site preloader
  header: { bg: '#0b0b11', cls: 'logo-mark' }, // site header, 28 px
  intro: { bg: '#07070c', cls: 'intro-mark' }, // site home page: the big logo of the first screen
  og: { bg: '#07070c', fill: '#c6ff3d' }, // link preview cards
};
const FILES = [
  [app, 'index.html'],
  [site, '_templates/page.html'],
  [site, '_pages/home.html'],
  [site, 'tools/og/en.html'],
  [site, 'tools/og/ru.html'],
];

export function syncText(text) {
  return text.replace(/<!-- logo:(\w+) -->[\s\S]*?<!-- \/logo -->/g, (_, name) => {
    if (!PLACES[name]) throw new Error(`unknown logo place ${name}`);
    return `<!-- logo:${name} -->${logoSvg(PLACES[name])}<!-- /logo -->`;
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const [base, path] of FILES) {
    const url = new URL(path, base);
    if (!existsSync(url)) continue; // the site may not be next to the app
    const before = readFileSync(url, 'utf8');
    const after = syncText(before);
    if (after !== before) writeFileSync(url, after);
    console.log((after !== before ? 'updated ' : 'same    ') + path);
  }
}
