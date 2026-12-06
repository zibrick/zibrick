import { defineBoot } from '#q-app';
import { Notify } from 'quasar';
import { i18n, setLanguage, detectLanguage } from '@/i18n/index.js';

export default defineBoot(async ({ app }) => {
  app.use(i18n);
  // browser language on first visit, the user's choice afterwards
  await setLanguage(detectLanguage(), { remember: false });
  // every pop-up notification can be closed at once, so it never covers the buttons underneath
  // (a notification with its own buttons, like "Update", brings its own "Later")
  Notify.setDefaults({
    position: 'top',
    actions: [{ icon: 'close', round: true, dense: true, color: 'white', 'aria-label': i18n.global.t('common.close') }],
  });
});
