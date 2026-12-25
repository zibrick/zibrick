// Feature registry: every tab of the app is one entry here.
//
// To add a feature:
//   1. create src/features/<name>/<Name>Panel.vue (and a store in src/stores if it keeps state)
//   2. add an entry below — it becomes a tab and a route (#/<id>)
// `primary` features go to the bottom navigation on phones/tablets (first 4–5),
// the rest to the "More" sheet. `title` is an i18n key.
// `requires`: what the brick model must support for the tab to appear (a feature
// name, 'sensor:<id>' or an array — see lib/bricks/registry.js). Tabs a model
// can't use are hidden, never shown disabled.
// `stores` are instantiated at startup so their connection hooks / pollers are
// active even before the tab is opened. `component` is a lazy loader used by the router.
import { useDriveStore } from '../stores/drive.js';
import { useMacroStore } from '../stores/macro.js';
import { useMotorsStore } from '../stores/motors.js';
import { useSensorsStore } from '../stores/sensors.js';
import { useKitStore } from '../stores/kit.js';
import { useFilesStore } from '../stores/files.js';
import { useMailboxStore } from '../stores/mailbox.js';
import { useLejosStore } from '../stores/lejos.js';
import { useProgramStore } from '../stores/program.js';
import { useControlsStore } from '../stores/controls.js';
import { useFleetStore } from '../stores/fleet.js';

export const features = [
  {
    id: 'drive',
    requires: 'motors',
    primary: true, // shown in the bottom navigation on phones
    title: 'tabs.drive',
    icon: 'sports_esports',
    component: () => import('./drive/DrivePanel.vue'),
    stores: [useDriveStore, useMacroStore],
  },
  {
    id: 'blocks',
    primary: true,
    title: 'tabs.blocks',
    icon: 'extension',
    component: () => import('./blocks/BlocksPanel.vue'),
    stores: [useProgramStore],
    wide: true,
  },
  {
    id: 'test',
    primary: true,
    title: 'tabs.test',
    icon: 'fact_check',
    component: () => import('./test/TestPanel.vue'),
    stores: [],
  },
  {
    id: 'motors',
    requires: 'motors',
    title: 'tabs.motors',
    icon: 'settings',
    component: () => import('./motors/MotorsPanel.vue'),
    stores: [useMotorsStore],
  },
  {
    // "My remote": sliders and buttons for one's own build, on one or several hubs
    id: 'controls',
    requires: 'motors',
    title: 'tabs.controls',
    icon: 'tune',
    component: () => import('./controls/ControlsPanel.vue'),
    stores: [useControlsStore],
  },
  {
    id: 'sensors',
    requires: 'sensors',
    primary: true,
    title: 'tabs.sensors',
    icon: 'sensors',
    component: () => import('./sensors/SensorsPanel.vue'),
    stores: [useSensorsStore, useKitStore],
  },
  {
    id: 'sound',
    requires: 'tone|sounds',
    primary: true,
    title: 'tabs.sound',
    icon: 'music_note',
    component: () => import('./sound/SoundPanel.vue'),
  },
  {
    id: 'files',
    requires: 'files',
    title: 'tabs.files',
    icon: 'folder',
    component: () => import('./files/FilesPanel.vue'),
    stores: [useFilesStore],
  },
  {
    id: 'mailbox',
    requires: 'mailbox',
    title: 'tabs.mailbox',
    icon: 'mail',
    component: () => import('./mailbox/MailboxPanel.vue'),
    stores: [useMailboxStore],
  },
  {
    // the brick's screen live and its buttons (NXT, EV3)
    id: 'screen',
    requires: 'screen',
    title: 'tabs.screen',
    icon: 'tv',
    component: () => import('./screen/ScreenPanel.vue'),
  },
  {
    id: 'brick',
    title: 'tabs.brick',
    icon: 'memory',
    component: () => import('./brick/BrickPanel.vue'),
    stores: [useLejosStore],
  },
];

/** Tabs the brick model supports. */
export const featuresFor = (can) => features.filter((f) => can(f.requires));

/** Instantiate all feature stores (call once after Pinia is installed). */
export function initFeatures() {
  for (const f of features) for (const useStore of f.stores ?? []) useStore();
  useFleetStore(); // robots 2–4: their stores listen to their connections from the start
}
