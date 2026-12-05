import { defineBoot } from '#q-app';
import { initFeatures } from '@/features/index.js';

// Instantiate every feature's stores once, so connection hooks and pollers
// are active even before their tab is opened.
export default defineBoot(() => {
  initFeatures();
});
