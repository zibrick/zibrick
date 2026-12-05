import { defineBoot } from '#q-app';
import { i18n, setLanguage, detectLanguage } from '@/i18n/index.js';

export default defineBoot(async ({ app }) => {
  app.use(i18n);
  // browser language on first visit, the user's choice afterwards
  await setLanguage(detectLanguage(), { remember: false });
});
