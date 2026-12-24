import { slotStore, slotKey } from './robotSlot.js';
import { computed, watch } from 'vue';
import { KITS, kitsFor } from '../lib/kits.js';
import { useConnectionStore } from './connection.js';
import { persistedReactive } from '../composables/persisted.js';
import { useSensorsStore } from './sensors.js';
import { useDriveStore } from './drive.js';
import { useLogStore } from './log.js';
import { t, tr } from '../i18n/index.js';

// one per robot (stores/robotSlot.js)
export const useKitStore = slotStore('kit', (slot) => () => {
  const sensors = useSensorsStore(slot);
  const drive = useDriveStore(slot);
  const log = useLogStore();
  const conn = useConnectionStore(slot);

  // light: calibration of the light sensor (raw % on the black line and on white paper)
  const settings = persistedReactive(slotKey('kit', slot), { id: 'edu9797', applied: false, light: { black: null, white: null } });
  const kit = computed(() => KITS[settings.id] ?? KITS.other);

  /** Configure sensor ports and robot model for the chosen kit. */
  function apply(id = settings.id) {
    settings.id = KITS[id] ? id : 'other';
    const k = kit.value;
    // the default kit at first start may be of another model (a new robot 2–4, a new profile for
    // a Technic Hub): its NXT ports and robot don't apply there — the model's own defaults stay
    settings.applied = true;
    if (!kitsFor(conn.brick.id).includes(settings.id)) return;
    if (k.sensors) k.sensors.forEach((s, p) => sensors.configure(p, s).catch(() => {}));
    if (k.robot) drive.settings.robot = k.robot;
    log.info(t('kits.applied', { kit: tr(k.title) }));
  }
  // first start: set the ports up for the default kit
  if (!settings.applied) apply();
  // another brick model: its last kit, or its first own kit, without touching ports
  // (the sensor and drive stores restore their own per-model settings)
  settings.byModel ??= {};
  watch(
    () => conn.brick.id,
    (id, old) => {
      if (old) settings.byModel[old] = settings.id;
      const ok = kitsFor(id);
      // at start-up the current kit is the newest; byModel holds the kit when the model was left
      const saved = old ? settings.byModel[id] : null;
      if (ok.includes(saved)) settings.id = saved;
      else if (old || !ok.includes(settings.id)) settings.id = ok.find((k) => KITS[k].brick === id) ?? ok[0];
    },
    { immediate: true },
  );

  /** Threshold between line and floor: middle of the calibration, 45 % if not calibrated. */
  const lightThreshold = computed(() => {
    const { black, white } = settings.light;
    return black != null && white != null && white > black ? Math.round((black + white) / 2) : 45;
  });

  return { settings, kit, apply, lightThreshold };
});
