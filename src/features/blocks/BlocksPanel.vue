<template>
  <div class="blocks-root column no-wrap" :class="{ focus, 'bg-page': focus }">
    <div class="row items-center no-wrap q-gutter-sm q-pb-sm toolbar">
      <q-btn
        v-if="!program.running"
        color="positive"
        icon="flag"
        :label="compact ? undefined : $t('blocks.start')"
        unelevated
        :round="compact"
        :size="compact ? 'md' : undefined"
        @click="runProgram"
      />
      <q-btn v-else color="negative" icon="stop" :label="compact ? undefined : $t('common.stop')" unelevated :round="compact" @click="program.stop()" />

      <q-select
        v-model="program.current"
        :options="projectNames"
        dense
        outlined
        options-dense
        class="project-select"
        :label="compact ? undefined : $t('blocks.project')"
        @update:model-value="loadProject"
      />

      <q-btn-dropdown flat dense icon="auto_stories" :label="compact ? undefined : $t('blocks.examples')" no-caps>
        <q-list>
          <q-item v-for="(make, id) in EXAMPLES" :key="id" v-close-popup clickable @click="loadExample($t('examples.' + id), make())">
            <q-item-section>{{ $t('examples.' + id) }}</q-item-section>
          </q-item>
        </q-list>
      </q-btn-dropdown>

      <q-space />

      <!-- wide screens: every action as an icon button -->
      <template v-if="!compact">
        <div class="row items-center no-wrap" style="width: 180px">
          <q-icon name="speed" class="q-mr-sm" />
          <q-slider v-model="program.settings.stepDelay" :min="0" :max="1000" :step="50" dense />
          <q-tooltip>{{ $t('blocks.slowdownHint', { v: program.settings.stepDelay }) }}</q-tooltip>
        </div>
        <q-toggle v-model="program.settings.speak" icon="record_voice_over" dense><q-tooltip>{{ $t('blocks.speakHint') }}</q-tooltip></q-toggle>
        <q-btn flat dense round icon="emoji_symbols" :color="program.settings.icons ? 'primary' : undefined" @click="program.settings.icons = !program.settings.icons">
          <q-tooltip>{{ $t('blocks.iconsHint') }}</q-tooltip>
        </q-btn>
        <q-btn v-for="a in actions" :key="a.id" flat dense round :icon="a.icon" :color="a.active?.() ? 'primary' : undefined" @click="a.run">
          <q-tooltip>{{ $t(a.label) }}</q-tooltip>
        </q-btn>
        <q-btn v-if="focus" flat dense round icon="terminal" @click="sheet = true">
          <q-badge v-if="unread" color="negative" floating rounded>{{ unread }}</q-badge>
          <q-tooltip>{{ $t('blocks.output') }}</q-tooltip>
        </q-btn>
      </template>

      <!-- phones / tablets: output sheet + overflow menu -->
      <template v-else>
        <q-btn flat dense round icon="terminal" @click="sheet = true">
          <q-badge v-if="unread" color="negative" floating rounded>{{ unread }}</q-badge>
        </q-btn>
        <q-btn flat dense round icon="more_vert">
          <q-menu>
            <q-list style="min-width: 240px">
              <q-item>
                <q-item-section avatar><q-icon name="speed" /></q-item-section>
                <q-item-section>
                  <q-item-label caption>{{ $t('blocks.slowdown', { v: program.settings.stepDelay }) }}</q-item-label>
                  <q-slider v-model="program.settings.stepDelay" :min="0" :max="1000" :step="50" dense />
                </q-item-section>
              </q-item>
              <q-item tag="label">
                <q-item-section avatar><q-icon name="record_voice_over" /></q-item-section>
                <q-item-section>{{ $t('blocks.speak') }}</q-item-section>
                <q-item-section side><q-toggle v-model="program.settings.speak" dense /></q-item-section>
              </q-item>
              <q-item tag="label">
                <q-item-section avatar><q-icon name="emoji_symbols" /></q-item-section>
                <q-item-section>
                  <q-item-label>{{ $t('blocks.icons') }}</q-item-label>
                  <q-item-label caption>{{ $t('blocks.iconsCaption') }}</q-item-label>
                </q-item-section>
                <q-item-section side><q-toggle v-model="program.settings.icons" dense /></q-item-section>
              </q-item>
              <q-separator />
              <q-item v-for="a in actions" :key="a.id" v-close-popup clickable @click="a.run">
                <q-item-section avatar><q-icon :name="a.icon" :color="a.active?.() ? 'primary' : undefined" /></q-item-section>
                <q-item-section>{{ $t(a.label) }}</q-item-section>
              </q-item>
            </q-list>
          </q-menu>
        </q-btn>
      </template>
      <q-btn flat dense round :icon="focus ? 'fullscreen_exit' : 'fullscreen'" :color="focus ? 'primary' : undefined" @click="toggleFocus">
        <q-tooltip>{{ focus ? $t('blocks.focusExit') : $t('blocks.focus') }}</q-tooltip>
      </q-btn>
      <input ref="fileInput" type="file" accept=".json,.zibrick,.nxtblocks" hidden @change="importProject" />
    </div>

    <div class="row no-wrap col">
      <div ref="blocklyDiv" class="col blockly-host" />
      <ProgramSide v-if="!useSheet" class="side q-pl-sm" :code="showCode ? code : ''" />
    </div>

    <q-dialog v-if="useSheet" v-model="sheet" position="bottom" seamless>
      <q-card class="sheet">
        <q-bar class="bg-transparent">
          <div class="text-subtitle2">{{ program.running ? $t('blocks.running') : $t('blocks.output') }}</div>
          <q-space />
          <q-btn v-if="program.running" dense flat color="negative" icon="stop" :label="$t('common.stop')" @click="program.stop()" />
          <q-btn dense flat round icon="close" @click="sheet = false" />
        </q-bar>
        <q-card-section class="q-pt-none sheet-body">
          <ProgramSide class="full-height" sheet :code="showCode ? code : ''" />
        </q-card-section>
      </q-card>
    </q-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { Blockly, compile, lightTheme, darkTheme, lightIconsTheme, darkIconsTheme, applyBlocklyLocale, setBlockPorts } from './blocks.js';
import { toolbox } from './toolbox.js';
import { EXAMPLES } from './examples.js';
import { useProgramStore } from '../../stores/program.js';
import { useKitStore } from '../../stores/kit.js';
import { saveBlob } from '../../stores/files.js';
import { useConnectionStore } from '../../stores/connection.js';
import ProgramSide from './ProgramSide.vue';

const $q = useQuasar();
const { t, locale } = useI18n();
const program = useProgramStore();
const kit = useKitStore();
const conn = useConnectionStore();

const blocklyDiv = ref(null);
const fileInput = ref(null);
const showCode = ref(false);
const code = ref('');
let ws = null;
let resizeObs = null;
let saveTimer = null;
let loading = false;

const compact = computed(() => $q.screen.lt.md);
// the output column needs ~900px of width; below that it becomes a bottom sheet
const compactSide = computed(() => $q.screen.width < 900);
// output as a bottom sheet: on narrow screens, and in focus (fullscreen coding) mode
const focus = ref(false);
const useSheet = computed(() => compactSide.value || focus.value);
const sheet = ref(false);
const seen = ref(0);
const unread = computed(() => (sheet.value ? 0 : Math.max(0, program.output.length - seen.value)));
watch(sheet, (open) => open && (seen.value = program.output.length));
watch(() => program.output.length, (n) => sheet.value && (seen.value = n));

// secondary actions: icon buttons on wide screens, a menu on phones
const actions = [
  { id: 'new', icon: 'add', label: 'blocks.new', run: () => newProject() },
  { id: 'rename', icon: 'edit', label: 'brick.rename', run: () => renameProject() },
  { id: 'delete', icon: 'delete', label: 'blocks.delete', run: () => deleteProject() },
  { id: 'code', icon: 'code', label: 'blocks.showCode', run: () => toggleCode(), active: () => showCode.value },
  { id: 'export', icon: 'download', label: 'blocks.export', run: () => exportProject() },
  { id: 'import', icon: 'upload', label: 'blocks.import', run: () => fileInput.value.click() },
];

function toggleCode() {
  showCode.value = !showCode.value;
  if (showCode.value && useSheet.value) sheet.value = true;
}

const projectNames = computed(() => {
  const names = Object.keys(program.projects);
  if (!names.includes(program.current)) names.unshift(program.current);
  return names;
});


function theme() {
  if (program.settings.icons) return $q.dark.isActive ? darkIconsTheme : lightIconsTheme;
  return $q.dark.isActive ? darkTheme : lightTheme;
}

function saveNow() {
  if (!ws || loading) return;
  program.projects[program.current] = Blockly.serialization.workspaces.save(ws);
  code.value = compile(ws);
}

function loadJson(json) {
  loading = true;
  try {
    ws.clear();
    if (json) Blockly.serialization.workspaces.load(json, ws);
  } finally {
    loading = false;
  }
  saveNow();
}

function loadProject(name) {
  if (program.running) program.stop();
  loadJson(program.projects[name] ?? EXAMPLES.square());
}

function loadExample(name, json) {
  let target = name;
  for (let i = 2; program.projects[target]; i++) target = `${name} ${i}`;
  program.current = target;
  loadJson(json);
}

function ask(title, value = '') {
  return new Promise((resolve) => {
    $q.dialog({ title, prompt: { model: value, type: 'text' }, cancel: true }).onOk(resolve).onCancel(() => resolve(null));
  });
}

async function newProject() {
  const name = await ask(t('blocks.projectName'), t('blocks.projectN', { n: Object.keys(program.projects).length + 1 }));
  if (!name) return;
  saveNow();
  program.current = name;
  loadJson(program.projects[name] ?? null);
}

async function renameProject() {
  const name = await ask(t('blocks.newName'), program.current);
  if (!name || name === program.current) return;
  program.projects[name] = program.projects[program.current];
  delete program.projects[program.current];
  program.current = name;
}

function deleteProject() {
  $q.dialog({ title: t('blocks.deleteConfirm'), message: program.current, cancel: true, ok: { color: 'negative', label: t('common.delete') } }).onOk(() => {
    delete program.projects[program.current];
    program.current = Object.keys(program.projects)[0] ?? t('blocks.defaultProject');
    loadProject(program.current);
  });
}

function exportProject() {
  saveNow();
  saveBlob(`${program.current}.zibrick`, JSON.stringify(program.projects[program.current], null, 1), 'application/json');
}

async function importProject(e) {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const json = JSON.parse(await f.text());
    program.current = f.name.replace(/\.(json|zibrick|nxtblocks)$/, '');
    loadJson(json);
  } catch (err) {
    $q.notify({ type: 'negative', message: t('blocks.openError', { msg: err.message }) });
  }
}

function runProgram() {
  saveNow();
  seen.value = 0;
  // on small screens show the simulator / output while the program runs
  if (useSheet.value && conn.isSim) sheet.value = true;
  program.run(code.value, (id) => ws?.highlightBlock(id));
}

watch(
  () => $q.dark.isActive,
  () => ws?.setTheme(theme()),
);

// (Re)create the workspace: block texts are resolved when blocks are created,
// so a language or icons-mode change means a fresh workspace.
async function mountWorkspace() {
  const icons = program.settings.icons;
  await applyBlocklyLocale(locale.value, { icons });
  setBlockPorts(conn.brick);
  if (!blocklyDiv.value) return; // unmounted while loading
  ws = Blockly.inject(blocklyDiv.value, {
    toolbox: toolbox(icons, { color: kit.kit.color, can: conn.can }),
    renderer: 'zelos',
    theme: theme(),
    trashcan: true,
    grid: { spacing: 40, length: 2, colour: 'rgba(128,128,128,0.3)', snap: true },
    // icons mode: bigger blocks for small fingers
    zoom: { controls: true, wheel: true, startScale: ($q.screen.lt.sm ? 0.55 : 0.7) * (icons ? 1.2 : 1), maxScale: 2.5, minScale: 0.3, pinch: true },
    move: { scrollbars: true, drag: true, wheel: false },
  });
  loadProject(program.current);
  ws.addChangeListener((e) => {
    if (e.isUiEvent) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 300);
  });
}

onMounted(async () => {
  await mountWorkspace();
  if (!ws) return;
  resizeObs = new ResizeObserver(() => ws && Blockly.svgResize(ws));
  resizeObs.observe(blocklyDiv.value);
});

// another brick model or kit: the toolbox shows only blocks it can run
watch(
  () => [conn.brick.id, kit.kit.color],
  () => {
    setBlockPorts(conn.brick);
    ws?.updateToolbox(toolbox(program.settings.icons, { color: kit.kit.color, can: conn.can }));
  },
);

watch(
  () => program.settings.icons,
  async () => {
    if (!ws) return;
    if (program.running) program.stop();
    clearTimeout(saveTimer);
    saveNow();
    ws.dispose();
    ws = null;
    await mountWorkspace();
  },
);

// ---- fullscreen coding ----
// The workspace covers the whole screen (header, navigation and the output
// column hidden) and the browser goes fullscreen too, hiding the address bar
// on phones. Leaving browser fullscreen (Esc, back gesture) leaves the mode.
let ownFullscreen = false;
async function toggleFocus() {
  focus.value = !focus.value;
  if (focus.value && !$q.fullscreen.isActive) {
    ownFullscreen = await $q.fullscreen.request().then(() => true, () => false);
  } else if (!focus.value && ownFullscreen) {
    ownFullscreen = false;
    if ($q.fullscreen.isActive) $q.fullscreen.exit().catch(() => {});
  }
}
watch(
  () => $q.fullscreen.isActive,
  (active) => {
    if (!active && ownFullscreen) {
      ownFullscreen = false;
      focus.value = false;
    }
  },
);
watch(focus, () => nextTick(() => ws && Blockly.svgResize(ws)));
// Esc also leaves the mode when the browser refused fullscreen (e.g. iPhone)
const onKey = (e) => e.key === 'Escape' && focus.value && !ownFullscreen && (focus.value = false);
window.addEventListener('keydown', onKey);

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  if (ownFullscreen && $q.fullscreen.isActive) $q.fullscreen.exit().catch(() => {});
  clearTimeout(saveTimer);
  saveNow();
  resizeObs?.disconnect();
  ws?.dispose();
  ws = null;
});
</script>

<style scoped>
.blocks-root {
  height: calc(100dvh - var(--app-chrome, 150px) - var(--safe-top) - var(--safe-bottom));
  min-height: 360px;
}
.toolbar {
  overflow: hidden;
}
/* fullscreen coding: above the header (z 2000) and footer, below dialogs/menus */
.blocks-root.focus {
  position: fixed;
  inset: 0;
  z-index: 2500;
  height: auto;
  padding: calc(8px + var(--safe-top)) calc(8px + var(--safe-right)) calc(8px + var(--safe-bottom)) calc(8px + var(--safe-left));
}
.bg-page {
  background: #fff;
}
.body--dark .bg-page {
  background: var(--q-dark-page);
}
.project-select {
  min-width: 120px;
  max-width: 260px;
  flex: 1 1 auto;
}
.blockly-host {
  min-width: 0;
  border: 1px solid rgba(128, 128, 128, 0.3);
  border-radius: 6px;
  overflow: hidden;
}
.side {
  width: 340px;
  min-width: 240px;
}
.sheet {
  width: 100vw;
  max-width: 600px !important;
  border-radius: 12px 12px 0 0;
}
.sheet-body {
  height: min(55dvh, 520px);
  padding-bottom: calc(8px + env(safe-area-inset-bottom));
}
</style>
