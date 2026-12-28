<template>
  <div class="blocks-root column no-wrap" :class="{ focus, 'bg-page': focus, 'narrow-toolbox': narrowToolbox }">
    <div class="row items-center no-wrap q-gutter-sm q-pb-sm toolbar">
      <q-btn
        v-if="!program.running && !runChoice"
        color="positive"
        icon="flag"
        :label="compact ? undefined : $t('blocks.start')"
        :aria-label="$t('blocks.start')"
        unelevated
        :round="compact"
        :size="compact ? 'md' : undefined"
        @click="runProgram"
      />
      <!-- several robots: run on one of them or on all (a copy of the program each) -->
      <q-btn-dropdown
        v-else-if="!program.running"
        split
        color="positive"
        icon="flag"
        unelevated
        no-caps
        :label="runOnLabel"
        @click="runProgram"
      >
        <q-list>
          <q-item v-for="o in runOptions" :key="o.value" v-close-popup clickable :active="program.settings.runOn === o.value" @click="program.settings.runOn = o.value">
            <q-item-section avatar><span class="run-dot" :style="{ background: o.color }" /></q-item-section>
            <q-item-section>{{ o.label }}</q-item-section>
          </q-item>
        </q-list>
      </q-btn-dropdown>
      <q-btn v-else color="negative" icon="stop" :label="compact ? undefined : $t('common.stop')" :aria-label="$t('common.stop')" unelevated :round="compact" @click="program.stop()" />

      <q-select
        :model-value="program.current"
        :options="projectNames"
        dense
        outlined
        options-dense
        class="project-select"
        :label="compact ? undefined : $t('blocks.project')"
        @update:model-value="switchProject"
      />

      <q-btn-dropdown v-if="Object.keys(examples).length" flat dense icon="auto_stories" :label="compact ? undefined : $t('blocks.examples')" :aria-label="$t('blocks.examples')" no-caps>
        <q-list>
          <q-item v-for="(make, id) in examples" :key="id" v-close-popup clickable @click="loadExample($t('examples.' + id), make())">
            <q-item-section>{{ $t('examples.' + id) }}</q-item-section>
          </q-item>
        </q-list>
      </q-btn-dropdown>

      <q-space />

      <!-- wide screens: every action as an icon button (kids mode: none, only tiles) -->
      <template v-if="!compact && !kid.on">
        <div v-if="!onHub" class="row items-center no-wrap" style="width: 180px">
          <q-icon name="speed" class="q-mr-sm" />
          <q-slider v-model="program.settings.stepDelay" :min="0" :max="1000" :step="50" dense />
          <q-tooltip>{{ $t('blocks.slowdownHint', { v: program.settings.stepDelay }) }}</q-tooltip>
        </div>
        <q-toggle v-if="!onHub" v-model="program.settings.speak" icon="record_voice_over" dense><q-tooltip>{{ $t('blocks.speakHint') }}</q-tooltip></q-toggle>
        <q-btn-toggle v-model="program.settings.editor" :options="toggleOptions" flat dense toggle-color="primary" class="editor-toggle">
          <template v-for="o in editorOptions" #[o.slot] :key="o.value">
            <q-tooltip>{{ $t(o.hint) }}</q-tooltip>
          </template>
        </q-btn-toggle>
        <q-btn :aria-label="$t(labelOf(a))" v-for="a in actions" :key="a.id" flat dense round :icon="a.icon" :color="a.active?.() ? 'primary' : undefined" @click="a.run">
          <q-tooltip>{{ $t(labelOf(a)) }}</q-tooltip>
        </q-btn>
        <q-btn :aria-label="$t('blocks.output')" v-if="focus" flat dense round icon="terminal" @click="sheet = true">
          <q-badge v-if="unread" color="negative" floating rounded>{{ unread }}</q-badge>
          <q-tooltip>{{ $t('blocks.output') }}</q-tooltip>
        </q-btn>
      </template>

      <!-- phones / tablets: output sheet + overflow menu -->
      <template v-else>
        <q-btn :aria-label="$t('blocks.output')" flat dense round icon="terminal" @click="sheet = true">
          <q-badge v-if="unread" color="negative" floating rounded>{{ unread }}</q-badge>
        </q-btn>
        <q-btn v-if="!kid.on" :aria-label="$t('common.more')" flat dense round icon="more_vert">
          <q-menu>
            <q-list style="min-width: 240px">
              <q-item v-if="!onHub">
                <q-item-section avatar><q-icon name="speed" /></q-item-section>
                <q-item-section>
                  <q-item-label caption>{{ $t('blocks.slowdown', { v: program.settings.stepDelay }) }}</q-item-label>
                  <q-slider v-model="program.settings.stepDelay" :min="0" :max="1000" :step="50" dense />
                </q-item-section>
              </q-item>
              <q-item v-if="!onHub" tag="label">
                <q-item-section avatar><q-icon name="record_voice_over" /></q-item-section>
                <q-item-section>{{ $t('blocks.speak') }}</q-item-section>
                <q-item-section side><q-toggle v-model="program.settings.speak" dense /></q-item-section>
              </q-item>
              <q-item v-for="o in editorOptions" :key="o.value" v-close-popup clickable :active="program.settings.editor === o.value" @click="program.settings.editor = o.value">
                <q-item-section avatar><q-icon :name="o.icon" /></q-item-section>
                <q-item-section>
                  <q-item-label>{{ $t(o.label) }}</q-item-label>
                  <q-item-label caption>{{ $t(o.caption) }}</q-item-label>
                </q-item-section>
              </q-item>
              <q-separator />
              <q-item v-for="a in actions" :key="a.id" v-close-popup clickable @click="a.run">
                <q-item-section avatar><q-icon :name="a.icon" :color="a.active?.() ? 'primary' : undefined" /></q-item-section>
                <q-item-section>{{ $t(labelOf(a)) }}</q-item-section>
              </q-item>
            </q-list>
          </q-menu>
        </q-btn>
      </template>
      <q-btn :aria-label="focus ? $t('blocks.focusExit') : $t('blocks.focus')" flat dense round :icon="focus ? 'fullscreen_exit' : 'fullscreen'" :color="focus ? 'primary' : undefined" @click="toggleFocus">
        <q-tooltip>{{ focus ? $t('blocks.focusExit') : $t('blocks.focus') }}</q-tooltip>
      </q-btn>
      <input ref="fileInput" type="file" accept=".json,.zibrick,.nxtblocks,.llsp3,.llsp,.lms,.lmsp" hidden @change="importProject" />
      <ShareDialog v-model="shareOpen" :name="program.current" :project="shareProject" />
    </div>

    <!-- programs live only in this browser: now and then suggest a backup file -->
    <q-banner v-if="remindBackup && !kid.on" dense class="backup-banner q-mb-sm">
      <template #avatar><q-icon name="inventory_2" color="primary" /></template>
      {{ $t('blocks.backupReminder') }}
      <template #action>
        <q-btn flat no-caps color="primary" icon="download" :label="$t('blocks.backupNow')" @click="exportAll" />
        <q-btn flat no-caps :label="$t('blocks.backupLater')" @click="snoozeBackup" />
      </template>
    </q-banner>

    <q-banner v-if="task && !taskHidden" dense class="task-banner q-mb-sm">
      <template #avatar><q-icon name="assignment" color="primary" /></template>
      <div class="task-text">{{ task }}</div>
      <template #action>
        <q-btn flat round dense icon="close" :aria-label="$t('common.close')" @click="taskHidden = true" />
      </template>
    </q-banner>

    <div class="row no-wrap col">
      <div v-show="!tilesMode" ref="blocklyDiv" class="col blockly-host" />
      <div v-if="tilesMode" class="col tiles-host">
        <TileEditor v-if="tileProgram" :program="tileProgram" :can-program="tileCan" :ports="tilePorts" :running="runningTile" @change="saveTiles" />
        <q-banner v-else rounded class="bg-grey-3 text-dark q-ma-md">
          {{ $t('tiles.notTiles') }}
          <template #action>
            <q-btn v-if="!kid.on" flat no-caps :label="$t('tiles.openInBlocks')" @click="program.settings.editor = 'blocks'" />
            <q-btn flat no-caps icon="add" :label="$t('blocks.new')" @click="newProject" />
          </template>
        </q-banner>
      </div>
      <ProgramSide v-if="!useSheet" v-model:lang="codeLang" class="side q-pl-sm" :code="showCode ? shownCode : ''" :langs="!onHub" />
    </div>

    <q-dialog v-if="useSheet" v-model="sheet" position="bottom" seamless>
      <q-card class="sheet">
        <q-bar class="bg-transparent">
          <div class="text-subtitle2">{{ program.running ? $t('blocks.running') : $t('blocks.output') }}</div>
          <q-space />
          <q-btn v-if="program.running" dense flat color="negative" icon="stop" :label="$t('common.stop')" @click="program.stop()" />
          <q-btn :aria-label="$t('common.close')" dense flat round icon="close" @click="sheet = false" />
        </q-bar>
        <q-card-section class="q-pt-none sheet-body">
          <ProgramSide v-model:lang="codeLang" class="full-height" sheet :code="showCode ? shownCode : ''" :langs="!onHub" />
        </q-card-section>
      </q-card>
    </q-dialog>

    <!-- hubs that run programs themselves: which ports the wheels are on -->
    <q-dialog v-model="wheelsOpen">
      <q-card style="min-width: 300px">
        <q-card-section>
          <div class="text-h6">{{ $t('blocks.wheels') }}</div>
          <div class="text-caption text-grey">{{ $t('blocks.wheelsHint') }}</div>
        </q-card-section>
        <q-card-section v-if="onHub" class="row q-col-gutter-md">
          <q-select v-model="wheelLeft" :options="motorOptions" emit-value map-options outlined dense class="col-6" :label="$t('blocks.wheelLeft')" />
          <q-select v-model="wheelRight" :options="motorOptions" emit-value map-options outlined dense class="col-6" :label="$t('blocks.wheelRight')" />
        </q-card-section>
        <!-- turns by angle are computed from the wheel size: correct it if 90° is not a quarter turn -->
        <q-card-section v-if="conn.can('tacho')" class="q-pt-none">
          <div class="text-subtitle2">{{ $t('blocks.wheelSize') }}</div>
          <div class="text-caption text-grey q-mb-sm">{{ $t(drive.isCar ? 'blocks.carSizeHint' : 'blocks.wheelSizeHint') }}</div>
          <div class="row q-col-gutter-md">
            <q-input v-model.number="wheelDiameter" type="number" step="0.1" min="1" outlined dense class="col-6" :label="$t('blocks.wheelDiameter')" suffix="cm" />
            <q-input v-if="drive.isCar" v-model.number="turnRadius" type="number" step="1" min="1" outlined dense class="col-6" :label="$t('blocks.turnRadius')" suffix="cm" />
            <q-input v-else v-model.number="wheelAxle" type="number" step="0.1" min="1" outlined dense class="col-6" :label="$t('blocks.wheelAxle')" suffix="cm" />
          </div>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn v-if="drive.settings.size[drive.settings.robot]" flat no-caps :label="$t('blocks.wheelSizeReset')" @click="delete drive.settings.size[drive.settings.robot]" />
          <q-btn v-close-popup flat :label="$t('common.ok')" color="primary" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </div>
</template>

<script setup>
import { ref, reactive, toRaw, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue';
import { safeName } from '@/lib/names.js';
import { persistedReactive } from '@/composables/persisted.js';
import ShareDialog from './ShareDialog.vue';
import { decodeShare } from '@/lib/share.js';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { Blockly, compile, lightTheme, darkTheme, lightIconsTheme, darkIconsTheme, applyBlocklyLocale, setBlockPorts, setRemoteParams } from './blocks.js';
import { useControlsStore } from '../../stores/controls.js';
import { toolbox, BLOCK_NEEDS } from './toolbox.js';
import { compilePython } from './python.js';
import { isLegoFile } from '@/lib/legoimport.js';
import { useDriveStore } from '../../stores/drive.js';
import { EXAMPLES, TILE_EXAMPLES, TILE_ONLY } from './examples.js';
import { makeBackup, isBackup, mergeBackup, backupFileName, backupDue, projectsHash, SNOOZE_DAYS } from '@/lib/backup.js';
import { useProgramStore } from '../../stores/program.js';
import { useKidStore } from '../../stores/kid.js';
import { useKitStore } from '../../stores/kit.js';
import { saveBlob } from '../../stores/files.js';
import { useConnectionStore } from '../../stores/connection.js';
import { useFleetStore } from '../../stores/fleet.js';
import { BRICKS } from '@/lib/bricks/index.js';
import { onBlocksCommand } from '@/lib/commandBus.js';
import ProgramSide from './ProgramSide.vue';
import TileEditor from './TileEditor.vue';
import { TILES, projectToTiles, tilesProject, emptyProgram, emptyLoops } from './tiles.js';
import { haptic } from '@/lib/haptics.js';

const $q = useQuasar();
const { t, locale } = useI18n();
const program = useProgramStore();
const kid = useKidStore();
const kit = useKitStore();
const conn = useConnectionStore();
const fleet = useFleetStore();
// the toolbox: what the model can do, and "with robot N" when there are several robots
// (not on a hub running the program itself: robots 2–4 are driven from here)
const canBlock = (need) => (need === 'fleet' ? fleet.many && !onHub.value : need === 'mecanum' ? drive.isMecanum && !onHub.value : conn.canProgram(need));
const drive = useDriveStore();
const controls = useControlsStore();
setRemoteParams(() => controls.params());
// the model runs programs itself (SPIKE): they are compiled to MicroPython and uploaded
const onHub = computed(() => conn.can('hubPrograms'));
const python = ref({ code: '', starts: 0 });
// only the examples whose every block the model can run
const blockTypesOf = (json) => JSON.stringify(json).match(/"type":"nxt_\w+"/g)?.map((m) => m.slice(8, -1)) ?? [];
const examples = computed(() => {
  const ctx = { usualPort: tilePorts.value.usual };
  const allTiles = (list = []) => list.flatMap((x) => [x, ...allTiles(x.body)]);
  // a tile example also needs every tile in the palette (a kit without a colour sensor has no colour tile)
  const fits = (json) =>
    blockTypesOf(json).every((ty) => canBlock(BLOCK_NEEDS[ty])) && allTiles(json.tiles?.rows.flat()).every((x) => tileCan(TILES[x.type].needs));
  // the tile editor offers the tile examples; the block editors, the block ones plus the tile ones that add something
  const list = tilesMode.value
    ? Object.entries(TILE_EXAMPLES)
    : [...Object.entries(EXAMPLES), ...Object.entries(TILE_EXAMPLES).filter(([id]) => !TILE_ONLY.includes(id))];
  return Object.fromEntries(
    list
      .map(([id, make]) => [id, () => make(ctx)])
      .filter(([, make]) => {
        const json = make();
        return fits(json) && (!tilesMode.value || projectToTiles(json));
      }),
  );
});

// ---- tiles: the picture mode for the youngest (TileEditor), same projects ----
// three editors for one project: blocks, blocks with emoji instead of words, tiles
const editorOptions = [
  { value: 'blocks', icon: 'extension', slot: 'e-blocks', label: 'blocks.modeBlocks', caption: 'blocks.modeBlocksCaption', hint: 'blocks.modeBlocksCaption' },
  { value: 'icons', icon: 'emoji_symbols', slot: 'e-icons', label: 'blocks.icons', caption: 'blocks.iconsCaption', hint: 'blocks.iconsHint' },
  { value: 'tiles', icon: 'apps', slot: 'e-tiles', label: 'tiles.mode', caption: 'tiles.modeCaption', hint: 'tiles.modeHint' },
];
// the toggle shows only the pictures (a `label` would be printed on the button)
const toggleOptions = editorOptions.map(({ value, icon, slot }) => ({ value, icon, slot }));
const tilesMode = computed(() => program.settings.editor === 'tiles');
// backup reminder (lib/backup.js): when it was last saved and what the programs looked like then
const backupState = persistedReactive('backup', { first: Date.now(), last: 0, lastHash: '', snooze: 0 });
const backupTick = ref(Date.now()); // re-check now and then while the tab is open
const backupTimer = setInterval(() => (backupTick.value = Date.now()), 60 * 60 * 1000);
onBeforeUnmount(() => clearInterval(backupTimer));
const remindBackup = computed(() => backupDue(program.projects, backupState, backupTick.value));
function snoozeBackup() {
  backupState.snooze = Date.now() + SNOOZE_DAYS * 24 * 3600 * 1000;
}
// what the tiles may use: the model's abilities and the kit's sensors (as the toolbox)
const tileCan = (need) => (need === 'mecanum' ? drive.isMecanum && !onHub.value : conn.canProgram(need)) && (kit.kit.color || need !== 'sensor:colorFull');
const emojiMode = () => program.settings.editor === 'icons';
let wsEmoji = null; // which messages the Blockly workspace was built with
const tileProgram = ref(null); // null: this project has blocks that have no tile
const runningTile = ref(null);
const tilePorts = computed(() => ({
  motor: conn.brick.motorPorts,
  sensor: Array.from({ length: conn.brick.sensorPorts }, (_, i) => conn.brick.portNames?.[i] ?? String(i + 1)),
  usual: (p) => conn.brick.usualSensorPorts?.[p] ?? p,
}));
// tiles are compiled through a workspace without a screen
let headless = null;
// a task from the teacher's link stays with the program (shown above it)
function keepTask(json) {
  const old = program.projects[program.current]?.task;
  if (old) json.task = old;
  return json;
}
const task = computed(() => program.projects[program.current]?.task ?? null);
const taskHidden = ref(false);
watch(() => program.current, () => (taskHidden.value = false));

function saveTiles() {
  if (!tileProgram.value) return;
  const json = keepTask(tilesProject(structuredClone(toRaw(tileProgram.value))));
  program.projects[program.current] = json;
  headless ??= new Blockly.Workspace();
  headless.clear();
  Blockly.serialization.workspaces.load(json, headless);
  compileFrom(headless);
}
function loadTiles(json) {
  const tiles = json ? projectToTiles(json) : emptyProgram();
  // a saved project comes from the store as a reactive proxy, which structuredClone refuses
  tileProgram.value = tiles ? reactive(structuredClone(toRaw(tiles))) : null;
  if (tiles) saveTiles();
}
// the code behind the blocks: what the app runs (JavaScript) or the same program in Python for a
// SPIKE hub (on hub models that is what runs)
const codeLang = ref('js');
const shownCode = computed(() => (onHub.value || codeLang.value === 'python' ? python.value.code : code.value));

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
const allActions = [
  { id: 'new', icon: 'add', label: 'blocks.new', run: () => newProject() },
  { id: 'rename', icon: 'edit', label: 'brick.rename', run: () => renameProject() },
  { id: 'delete', icon: 'delete', label: 'blocks.delete', run: () => deleteProject() },
  { id: 'code', icon: 'code', label: () => (onHub.value ? 'blocks.showPython' : 'blocks.showCode'), run: () => toggleCode(), active: () => showCode.value },
  { id: 'export', icon: 'download', label: 'blocks.export', run: () => exportProject() },
  { id: 'import', icon: 'upload', label: 'blocks.import', run: () => fileInput.value.click() },
  { id: 'llsp3', icon: 'output', label: 'blocks.exportLego', run: () => exportLego(), spike: true },
  { id: 'toBrick', icon: 'save_alt', label: 'blocks.toBrick', run: () => saveToBrick(), rxe: true },
  { id: 'share', icon: 'qr_code_2', label: 'share.action', run: () => openShare() },
  { id: 'backup', icon: 'inventory_2', label: 'blocks.backup', run: () => exportAll() },
  { id: 'wheels', icon: 'settings_input_component', label: 'blocks.wheels', run: () => (wheelsOpen.value = true), wheels: true },
];
const labelOf = (a) => (typeof a.label === 'function' ? a.label() : a.label);
const actions = computed(() => allActions.filter((a) => (!a.wheels || onHub.value || conn.can('tacho')) && (!a.spike || conn.brick.family === 'spike') && (!a.rxe || conn.can('rxePrograms|rbfPrograms'))));

// wheel ports for hub programs: stored like the wiring wizard's result
const wheelsOpen = ref(false);
const motorOptions = computed(() => conn.brick.motorPorts.map((label, value) => ({ label, value })));
const wheel = (side) =>
  computed({
    get: () => drive.robot[side],
    set: (v) => (drive.settings.wiring = { ...(drive.settings.wiring ?? {}), left: drive.robot.left, right: drive.robot.right, [side]: v }),
  });
const size = (key) =>
  computed({
    get: () => drive.robot[key],
    set: (v) => {
      if (!(Number(v) > 0)) return;
      const id = drive.settings.robot;
      drive.settings.size[id] = { ...drive.settings.size[id], [key]: Number(v) };
    },
  });
const wheelDiameter = size('wheel');
const wheelAxle = size('axle');
const turnRadius = size('turnRadius');
// the Python program has the turn factor built in
watch(() => [drive.robot.wheel, drive.robot.axle], () => onHub.value && saveNow());
const wheelLeft = wheel('left');
const wheelRight = wheel('right');
watch(() => [drive.robot.left, drive.robot.right], () => saveNow());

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
  if (wsEmoji) return $q.dark.isActive ? darkIconsTheme : lightIconsTheme;
  return $q.dark.isActive ? darkTheme : lightTheme;
}

function saveNow() {
  if (broken) return;
  if (tilesMode.value) return saveTiles();
  if (!ws || loading) return;
  program.projects[program.current] = keepTask(Blockly.serialization.workspaces.save(ws));
  compileFrom(ws);
}

function compileFrom(workspace) {
  code.value = compile(workspace);
  const r = drive.robot;
  const opts = program.pythonOptions() ?? { matrix: false, speaker: true, left: r.left, right: r.right, wheel: r.wheel, axle: r.axle, actionMotor: r.actionMotor };
  try {
    python.value = compilePython(workspace, opts);
  } catch (e) {
    if (onHub.value) throw e;
    python.value = { code: `# ${e.message}`, starts: 0 };
  }
}

// a program that can't be opened (a block of a newer ZiBrick, a broken file) stays stored
// as it is: the half-loaded workspace must not be saved over it
let broken = false;
function loadJson(json) {
  broken = false;
  try {
    if (tilesMode.value) return loadTiles(json);
    loading = true;
    try {
      ws.clear();
      if (json) Blockly.serialization.workspaces.load(json, ws);
    } finally {
      loading = false;
    }
  } catch (e) {
    broken = true;
    ws?.clear();
    $q.notify({ type: 'negative', message: t('blocks.openError', { msg: e.message }) });
    return;
  }
  saveNow();
}

// a name no other program has: "name", "name (2)", "name (3)"...
function freeName(base) {
  base = safeName(base) || t('blocks.defaultProject');
  let name = base;
  for (let i = 2; program.projects[name]; i++) name = `${base} (${i})`;
  return name;
}

// the select: keep the last edit of the program being left, then open the other one
function switchProject(name) {
  if (name === program.current) return;
  clearTimeout(saveTimer);
  saveNow();
  program.current = name;
  loadProject(name);
}

function loadProject(name) {
  if (program.running) program.stop();
  // a project not saved yet: an empty row of tiles, or the square example in blocks
  loadJson(program.projects[name] ?? (tilesMode.value ? null : EXAMPLES.square()));
}

function loadExample(name, json) {
  clearTimeout(saveTimer);
  saveNow();
  program.current = freeName(name);
  loadJson(json);
}

function ask(title, value = '') {
  return new Promise((resolve) => {
    $q.dialog({ title, prompt: { model: value, type: 'text' }, cancel: true })
      .onOk((v) => resolve(safeName(v)))
      .onCancel(() => resolve(null));
  });
}

async function newProject() {
  let n = Object.keys(program.projects).length + 1;
  while (program.projects[t('blocks.projectN', { n })]) n++;
  const name = await ask(t('blocks.projectName'), t('blocks.projectN', { n }));
  if (!name) return;
  clearTimeout(saveTimer);
  saveNow();
  // a name that is taken opens that program instead of wiping it
  program.current = name;
  loadProject(name);
}

async function renameProject() {
  const name = await ask(t('blocks.newName'), program.current);
  if (!name || name === program.current) return;
  if (program.projects[name]) {
    $q.notify({ type: 'warning', message: t('blocks.nameTaken', { name }) });
    return;
  }
  clearTimeout(saveTimer);
  saveNow();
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
  if (f) await openFile(f);
}

// a file from "Open", from Android's "Share" menu or from the computer's file manager (lib/incoming.js)
async function openFile(f) {
  try {
    if (isLegoFile(f.name)) return await importLego(f);
    const json = JSON.parse(await f.text());
    if (isBackup(json)) return restoreBackup(json);
    if (!json || typeof json !== 'object') throw new Error(t('blocks.notProgram'));
    clearTimeout(saveTimer);
    saveNow();
    const name = freeName(f.name.replace(/\.(json|zibrick|nxtblocks)$/, ''));
    program.projects[name] = json;
    program.current = name;
    // the tile editor shows only programs made of tiles; others open in blocks
    if (tilesMode.value && !kid.on && !projectToTiles(json)) program.settings.editor = 'blocks';
    else loadJson(json);
  } catch (err) {
    $q.notify({ type: 'negative', message: t('blocks.openError', { msg: err.message }) });
  }
}

// a program from LEGO's apps (SPIKE, Robot Inventor, EV3 Classroom): converted to blocks
async function importLego(f) {
  const { readLegoFile, scratchToBlockly } = await import('@/lib/legoimport.js');
  const lego = await readLegoFile(new Uint8Array(await f.arrayBuffer()), f.name);
  if (lego.kind === 'python') {
    $q.dialog({ title: lego.name, message: t('legoImport.python') });
    return;
  }
  const { json, total, converted, missing, badPorts } = scratchToBlockly(lego.project, {
    motorPorts: conn.brick.motorPorts.length,
    sensorPorts: conn.brick.sensorPorts,
  });
  clearTimeout(saveTimer);
  saveNow();
  const name = freeName(lego.name);
  program.projects[name] = json;
  program.current = name;
  // the tile editor shows only programs made of tiles; LEGO programs open in blocks
  if (tilesMode.value && !kid.on && !projectToTiles(json)) program.settings.editor = 'blocks';
  else loadJson(json);
  const lost = Object.entries(missing).map(([op, n]) => `${op.replace(/^(flipper|horizontal|ev3)[a-z]*_/, '')}${n > 1 ? ` ×${n}` : ''}`);
  $q.dialog({
    title: t('legoImport.title', { name }),
    message: [t('legoImport.result', { converted, total }), lost.length ? t('legoImport.missing', { list: lost.join(', ') }) : t('legoImport.all'),
      ...(badPorts.length ? [t('legoImport.badPorts', { list: [...new Set(badPorts.map((p) => p.slice(2)))].sort().join(', '), model: conn.brick.title })] : []),
      t('legoImport.check')].join('\n\n'),
    style: 'white-space: pre-line',
  });
}

// all programs in one file, opened again with the same "Open" button
function exportAll() {
  saveNow();
  saveBlob(backupFileName(), JSON.stringify(makeBackup(program.projects)), 'application/json');
  Object.assign(backupState, { last: Date.now(), lastHash: projectsHash(program.projects), snooze: 0 });
}

// a program for LEGO's SPIKE App (word blocks), lib/legoexport.js
async function exportLego() {
  saveNow();
  const { makeLlsp3 } = await import('@/lib/legoexport.js');
  const { bytes, total, converted, missing } = makeLlsp3(program.current, program.projects[program.current] ?? {}, { robot: drive.robot });
  saveBlob(`${program.current}.llsp3`, bytes, 'application/zip');
  const lost = Object.entries(missing).map(([op, n]) => `${op.replace(/^nxt_/, '')}${n > 1 ? ` ×${n}` : ''}`);
  $q.dialog({
    title: t('legoExport.title'),
    message: [t('legoExport.result', { converted, total }), ...(lost.length ? [t('legoExport.missing', { list: lost.join(', ') })] : []), t('legoExport.check')].join('\n\n'),
    style: 'white-space: pre-line',
  });
}

// ---- NXT: the program on the brick itself (features/blocks/nxtcode.js) ----
const REASONS = ['sensorConflict', 'car', 'recursion', 'textVariable'];
async function saveToBrick() {
  saveNow();
  // NXT: .rxe (nxtcode.js), EV3: .rbf (ev3code.js)
  const ev3 = conn.can('rbfPrograms');
  const { compile, fileName } = ev3
    ? await import('./ev3code.js').then((m) => ({ compile: m.compileRbf, fileName: m.rbfName }))
    : await import('./nxtcode.js').then((m) => ({ compile: m.compileRxe, fileName: m.rxeName }));
  const ws = new Blockly.Workspace();
  let res;
  try {
    Blockly.serialization.workspaces.load(program.projects[program.current] ?? {}, ws);
    const r = drive.robot;
    res = compile(ws, {
      left: r.left, right: r.right, dirLeft: r.dirLeft ?? 1, dirRight: r.dirRight ?? 1, wheel: r.wheel, axle: r.axle,
      actionMotor: r.actionMotor ?? null, car: drive.isCar, lightThreshold: kit.lightThreshold,
      ...(drive.isMecanum ? { leftRear: r.leftRear, rightRear: r.rightRear } : {}),
    });
  } catch (e) {
    $q.notify({ type: 'negative', message: t('program.error', { msg: e.message }) });
    return;
  } finally {
    ws.dispose();
  }
  if (!res.starts) return $q.notify({ message: t('program.noStart') });
  if (!conn.connected) return $q.notify({ type: 'warning', message: t('toBrick.connect') });
  if (res.unsupported.length) {
    const list = res.unsupported.map((u) => (REASONS.includes(u) ? t('toBrick.' + u) : u.replace(/^nxt_/, ''))).join(', ');
    const go = await new Promise((resolve) =>
      $q.dialog({ title: t('toBrick.title'), message: t('toBrick.unsupported', { list }), cancel: true, ok: { label: t('toBrick.continue'), flat: true, color: 'primary' } })
        .onOk(() => resolve(true))
        .onCancel(() => resolve(false))
        .onDismiss(() => resolve(false)),
    );
    if (!go) return;
  }
  const name = fileName(program.current);
  const wait = $q.notify({ group: false, timeout: 0, spinner: true, message: t('toBrick.uploading', { name }) });
  try {
    await program.uploadRxe(name, res.bytes);
  } catch (e) {
    wait();
    $q.notify({ type: 'negative', message: t('program.error', { msg: e.message }) });
    return;
  }
  wait();
  $q.dialog({ title: t('toBrick.title'), message: ev3 ? t('toBrick.doneEv3', { name: name.replace(/\.rbf$/, '') }) : t('toBrick.done', { name }), cancel: { label: t('common.ok'), flat: true }, ok: { label: t('toBrick.run'), color: 'primary', unelevated: true } })
    .onOk(() => Promise.resolve(conn.nxt?.startProgram(name)).catch((e) => $q.notify({ type: 'negative', message: e.message })));
}

// ---- share by link / QR (lib/share.js) ----
const shareOpen = ref(false);
const shareProject = ref(null);
function openShare() {
  saveNow();
  shareProject.value = program.projects[program.current] ?? null;
  shareOpen.value = true;
}
// a shared link opened: MainLayout keeps its code until the Programs tab can take it
async function openPendingShare() {
  const code = sessionStorage.getItem('webnxt.pendingShare');
  if (!code) return;
  sessionStorage.removeItem('webnxt.pendingShare');
  let shared;
  try {
    shared = await decodeShare(code);
  } catch {
    $q.notify({ type: 'negative', message: t('share.broken') });
    return;
  }
  if (!shared.project.blocks && shared.project.tiles) shared.project = tilesProject(shared.project.tiles);
  const brick = shared.model ? BRICKS[shared.model] : null;
  const message = [t('share.openText', { name: shared.name }), shared.task, brick && brick !== conn.brick ? t('share.forModel', { model: brick.title }) : null]
    .filter(Boolean)
    .join('\n\n');
  $q.dialog({ title: t(shared.task ? 'share.openTask' : 'share.openTitle'), message, style: 'white-space: pre-line', cancel: { label: t('common.cancel'), flat: true }, ok: { label: t('share.open'), color: 'primary' } }).onOk(async () => {
    clearTimeout(saveTimer);
    saveNow();
    // the program is for another robot: switch to it unless one is connected right now
    if (brick && brick !== conn.brick && !conn.connected) await conn.setModel(shared.model);
    const name = freeName(shared.name || t('blocks.defaultProject'));
    if (shared.task) shared.project.task = shared.task;
    program.projects[name] = shared.project;
    program.current = name;
    if (tilesMode.value && !kid.on && !projectToTiles(shared.project)) program.settings.editor = 'blocks';
    else loadJson(shared.project);
  });
}

function restoreBackup(json) {
  saveNow();
  const { added, skipped } = mergeBackup(program.projects, json);
  $q.notify({ type: 'positive', message: t('blocks.restored', { n: added.length, skipped }) });
}

function runProgram() {
  saveNow();
  // a "repeat" with nothing inside does nothing (or hangs, if it repeats forever): say so and wait
  if (tilesMode.value && tileProgram.value && emptyLoops(tileProgram.value).length) {
    haptic('warn');
    $q.notify({ type: 'warning', icon: 'repeat', message: t('tiles.emptyLoop'), timeout: 4000 });
    return;
  }
  seen.value = 0;
  // on small screens show the simulator / output while the program runs
  if (useSheet.value && conn.isSim) sheet.value = true;
  const highlight = tilesMode.value ? (id) => (runningTile.value = id) : (id) => ws?.highlightBlock(id);
  program.run(code.value, highlight, { python: onHub.value ? python.value : undefined, slots: runSlots() });
}

// several robots: where the Start button runs the program (program.settings.runOn: a robot or 'all')
const runChoice = computed(() => fleet.connectedSlots.length > 1 && !onHub.value);
const runOptions = computed(() => (locale.value, [
  ...fleet.robots.filter((r) => r.connected).map((r) => ({ value: r.slot, label: t('fleet.runOn', { n: r.slot, name: r.name }), color: r.color })),
  { value: 'all', label: t('fleet.runOnAll'), color: 'linear-gradient(90deg,' + fleet.robots.map((r) => r.color).join(',') + ')' },
]));
const runOnLabel = computed(() => (locale.value, program.settings.runOn === 'all' ? t('fleet.startAll') : t('fleet.startOn', { n: runSlots()[0] })));
function runSlots() {
  if (!runChoice.value) return [1];
  const on = program.settings.runOn;
  if (on === 'all') return fleet.connectedSlots;
  return fleet.connectedSlots.includes(on) ? [on] : [1];
}

watch(
  () => $q.dark.isActive,
  () => ws?.setTheme(theme()),
);

// A narrow phone: categories as icons only (toolbox.js), the column takes ~60 px instead of a third
// of the width. The full name is the row's title, for a long press / hover.
const narrowToolbox = computed(() => $q.screen.lt.sm);
const makeToolbox = (icons) => toolbox({ icons, color: kit.kit.color, can: canBlock, compact: narrowToolbox.value });
function categoryTitles() {
  for (const item of ws?.getToolbox()?.getToolboxItems() ?? []) {
    const div = item.getDiv?.();
    const name = Blockly.Msg[item.getId()];
    if (div && name) {
      div.title = name;
      div.setAttribute('aria-label', name);
    }
  }
}
function refreshToolbox() {
  ws?.updateToolbox(makeToolbox(wsEmoji));
  categoryTitles();
}
watch(narrowToolbox, refreshToolbox);

// (Re)create the workspace: block texts are resolved when blocks are created,
// so a language or icons-mode change means a fresh workspace.
async function mountWorkspace() {
  const icons = emojiMode();
  wsEmoji = icons;
  await applyBlocklyLocale(locale.value, { icons });
  setBlockPorts(conn.brick);
  if (!blocklyDiv.value) return; // unmounted while loading
  ws = Blockly.inject(blocklyDiv.value, {
    toolbox: makeToolbox(icons),
    renderer: 'zelos',
    theme: theme(),
    trashcan: true,
    grid: { spacing: 40, length: 2, colour: 'rgba(128,128,128,0.3)', snap: true },
    // emoji blocks: bigger for small fingers
    zoom: { controls: true, wheel: true, startScale: ($q.screen.lt.sm ? 0.55 : 0.7) * (icons ? 1.2 : 1), maxScale: 2.5, minScale: 0.3, pinch: true },
    move: { scrollbars: true, drag: true, wheel: false },
  });
  categoryTitles();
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
  openPendingShare();
  window.addEventListener('zibrick-share', openPendingShare);
  // commands from the command palette (lib/commandBus.js)
  offCommands = onBlocksCommand((action, arg) => {
    if (action === 'run') runProgram();
    else if (action === 'open') switchProject(arg);
    else if (action === 'openFile') openFile(arg);
    else if (action === 'new') newProject();
    else allActions.find((a) => a.id === action)?.run();
  });
});
let offCommands = null;
onBeforeUnmount(() => {
  window.removeEventListener('zibrick-share', openPendingShare);
  offCommands?.();
});

// another brick model or kit: the toolbox shows only blocks it can run
watch(
  () => [conn.brick.id, kit.kit.color, fleet.many],
  () => {
    setBlockPorts(conn.brick);
    saveNow();
    refreshToolbox();
  },
);

// another editor: the same project in it. Block texts are resolved when blocks
// are created, so words ⇄ emoji means a fresh Blockly workspace.
watch(
  () => program.settings.editor,
  async (editor, before) => {
    if (program.running) program.stop();
    clearTimeout(saveTimer);
    // keep the last edit of the editor being left (its debounced save may not have run)
    if (before !== 'tiles' && ws && !loading) program.projects[program.current] = keepTask(Blockly.serialization.workspaces.save(ws));
    if (editor === 'tiles') {
      tileProgram.value = null;
      loadProject(program.current);
    } else if (ws && wsEmoji === emojiMode()) {
      loadProject(program.current);
      nextTick(() => ws && Blockly.svgResize(ws));
    } else {
      ws?.dispose();
      ws = null;
      await mountWorkspace();
    }
  },
);
watch(() => program.running, (on) => !on && (runningTile.value = null));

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
/* a narrow phone: the category column holds only icons (toolbox.js compact) */
.blocks-root.narrow-toolbox :deep(.blocklyToolboxCategory) {
  padding: 0 4px 0 0 !important;
  height: 40px; /* a finger-sized row */
  line-height: 40px;
}
.blocks-root.narrow-toolbox :deep(.blocklyToolboxCategoryLabel) {
  font-size: 22px;
  padding: 0 6px;
}
.blocks-root.narrow-toolbox :deep(.blocklyToolboxCategoryIconClosed),
.blocks-root.narrow-toolbox :deep(.blocklyToolboxCategoryIcon) {
  display: none;
}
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
/* on a phone the project name shrinks first, so the buttons after it stay on the screen */
@media (max-width: 599px) {
  .project-select {
    min-width: 72px;
  }
}
.blockly-host {
  min-width: 0;
  border: 1px solid rgba(128, 128, 128, 0.3);
  border-radius: 6px;
  overflow: hidden;
}
.tiles-host {
  min-width: 0;
  min-height: 0;
  border: 1px solid rgba(128, 128, 128, 0.3);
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
.backup-banner,
.task-banner {
  border: 1px solid var(--q-primary);
  background: var(--accent-soft);
}
.task-text {
  white-space: pre-line;
  font-size: 1.1em;
}
.run-dot {
  display: inline-block;
  width: 14px;
  height: 14px;
  border-radius: 50%;
}
</style>
