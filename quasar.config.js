// https://v2.quasar.dev/quasar-cli-vite/quasar-config-file
import { readFileSync } from 'node:fs';
import { defineConfig } from '#q-app';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig(() => {
  return {
    // i18n first (stores log translated messages), then feature stores
    boot: ['i18n', 'storage', 'features'],

    css: ['app.css'],

    extras: ['roboto-font', 'material-icons'],

    build: {
      target: {
        browser: 'baseline-widely-available',
      },
      // hash mode: works from any static host or sub-folder without server rewrites
      vueRouterMode: 'hash',
      // relative asset paths, so dist/ can be served from a sub-path (e.g. GitHub Pages)
      publicPath: '',
      extendViteConf(viteConf) {
        // Blockly alone is ~900 KB
        viteConf.build.chunkSizeWarningLimit = 1500;
      },
      define: {
        // shown in the menu; CI sets it from the git tag (v1.0.0 → 1.0.0)
        __APP_VERSION__: JSON.stringify(process.env.APP_VERSION || pkg.version),
        // vue-i18n compile-time flags (Composition API only)
        __VUE_I18N_FULL_INSTALL__: true,
        __VUE_I18N_LEGACY_API__: false,
        __INTLIFY_PROD_DEVTOOLS__: false,
      },
    },

    devServer: {
      // self-signed https: phones on the LAN get a secure context, which
      // Web Serial / WebUSB require (localhost is secure anyway)
      https: true,
      // reachable from other devices by the computer's IP
      host: '0.0.0.0',
      open: false,
    },

    framework: {
      lang: 'en-US', // switched at runtime by src/i18n
      iconSet: 'material-icons',
      config: {
        // Contrast-checked (WCAG): white text on positive/negative >= 4.5:1.
        // primary is replaced at runtime by the chosen accent (src/lib/theme.js).
        brand: { primary: '#c6ff3d', secondary: '#26292b', positive: '#188833', negative: '#d32f2f', warning: '#f2c037', dark: '#0d0d13', 'dark-page': '#07070c' },
        notify: { position: 'top' },
        dark: true, // the theme store applies the saved choice
      },
      plugins: ['Notify', 'Dialog', 'Dark', 'AppFullscreen'],
    },

    animations: [],

    pwa: {
      workboxMode: 'GenerateSW',
      injectPWAMetaTags: true,
      // Offline: Workbox precaches every built file (app, Blockly, language packs,
      // fonts, icons); navigations fall back to index.html.
      extendPWAGenerateSWOptions(cfg) {
        cfg.maximumFileSizeToCacheInBytes = 4 * 1024 * 1024; // Blockly chunk is ~770 KB, keep headroom
        cfg.cleanupOutdatedCaches = true;
        // the micro:bit car program (1.4 MB) is downloaded once by those who have such a car: not precached
        cfg.globIgnores = [...(cfg.globIgnores ?? []), '**/microbit/*.hex', '**/store/*'];
        // store/: screenshots for the manifest (install dialogs, Microsoft Store), not needed offline
        // Android "Share → ZiBrick": files and links (public/share-target-sw.js, src/lib/incoming.js)
        cfg.importScripts = ['share-target-sw.js'];
        // a new version waits until the user presses "Update" (see src-pwa/register-sw.js)
        cfg.skipWaiting = false;
        cfg.clientsClaim = false;
      },
    },

    capacitor: {
      hideSplashscreen: true,
    },

    electron: {
      preloadScripts: ['electron-preload'],
      inspectPort: 5858,
      bundler: 'packager',
      packager: {},
      builder: { appId: 'zibrick' },
    },
  };
});
