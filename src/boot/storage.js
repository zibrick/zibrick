import { defineBoot } from '#q-app';
import { initStorage, loadValue, saveValue } from '@/lib/storage.js';
import { migrateProfile } from '@/lib/migrations.js';
import { t } from '@/i18n/index.js';

// Read the saved profiles into memory before any store starts (lib/storage.js), then update
// data of older versions (lib/migrations.js).
export default defineBoot(async () => {
  await initStorage({ defaultName: t('profiles.defaultName') });
  // data saved by an older version: up to date before any store reads it
  migrateProfile(loadValue, saveValue);
});
