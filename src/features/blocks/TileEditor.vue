<template>
  <!-- tile programming for the youngest: rows of big pictures, read left to right -->
  <div ref="root" class="tiles-root column no-wrap" :class="{ 'is-dragging': drag?.started }" @click="clearSelection" @contextmenu.prevent>
    <div ref="script" class="script col scroll" @pointerdown="downOnTile">
      <div v-for="(row, r) in program.rows" :key="r" :ref="(el) => tag(el, { kind: 'end', list: row })" class="tile-row row no-wrap items-center">
        <div :ref="(el) => tag(el, { kind: 'slot', list: row, index: 0 })" class="tile tile-start" :class="{ selected: selectedRow === r }" :style="{ '--cat': CATS.start.color }" role="button" tabindex="0" :aria-label="$t('tiles.startRow')" :aria-pressed="selectedRow === r" @click.stop="selectRow(r)" @keydown.enter.space.prevent.stop="selectRow(r)">
          <div class="tile-body"><q-icon name="flag" class="tile-icon" /></div>
        </div>
        <TileRow
          :list="row"
          :selected="selected"
          :cursor="cursor"
          :running="running"
          :ports="ports"
          :drop-at="dropAt"
          :dragging="drag?.started ? drag.tile : null"
          @select="select"
          @slot="setCursor"
        />
      </div>
      <q-btn flat no-caps icon="add" :label="$t('tiles.newRow')" class="q-mt-sm" @click.stop="addRow" />
    </div>

    <!-- settings of the selected tile: big buttons, no words -->
    <div v-if="selected || selectedRow != null" class="settings row items-center q-gutter-sm" @click.stop>
      <template v-if="selected">
        <div v-for="p in TILES[selected.type].params" :key="p.key" class="row no-wrap q-gutter-xs choice-group">
          <!-- "my sound": record with the microphone (tap again to stop, at most 5 s), listen -->
          <template v-if="p.kind === 'clip'">
            <button v-if="canRecord()" class="choice rec" :class="{ on: recording }" :aria-label="$t(recording ? 'tiles.stopRec' : 'tiles.record')" @click="toggleRecord">
              <q-icon :name="recording ? 'stop' : 'mic'" />
            </button>
            <button class="choice" :disabled="!selected.clip || recording" :aria-label="$t('tiles.listen')" @click="listen(selected.clip, selected.voice)"><q-icon name="play_arrow" /></button>
          </template>
          <!-- "my sound": another voice, ready-made or tuned with sliders -->
          <template v-else-if="p.kind === 'voice'">
            <VoicePresets :voice="selected.voice" @pick="pickVoice">
              <button class="choice" :class="{ on: selected.voice && !presetOf(selected.voice) }" :aria-label="$t('voice.title')" :title="$t('voice.title')" @click="tuning = true"><q-icon name="tune" /></button>
            </VoicePresets>
            <VoiceTuner v-model="tuning" :voice="selected.voice" :clip="selected.clip" @update:voice="(v) => { selected.voice = v; changed(); }" />
          </template>
          <button v-for="o in options(p)" :key="String(o.value)" class="choice" :class="{ on: selected[p.key] === o.value }" :style="o.style" :aria-label="String(o.value)" @click="set(p.key, o.value)">
            <q-icon v-if="o.icon" :name="o.icon" />
            <span v-else>{{ o.text }}</span>
          </button>
        </div>
        <q-space />
        <button class="choice" :aria-label="$t('tiles.moveLeft')" @click="move(-1)"><q-icon name="chevron_left" /></button>
        <button class="choice" :aria-label="$t('tiles.moveRight')" @click="move(1)"><q-icon name="chevron_right" /></button>
        <button class="choice danger" :aria-label="$t('common.delete')" @click="remove"><q-icon name="delete" /></button>
      </template>
      <template v-else>
        <q-space />
        <button v-if="program.rows.length > 1" class="choice danger" :aria-label="$t('tiles.deleteRow')" @click="removeRow"><q-icon name="delete" /></button>
      </template>
    </div>

    <!-- the palette: tap a tile to put it where the + glows -->
    <div class="palette row no-wrap q-gutter-sm" @click.stop>
      <button v-if="voiceAvailable" class="choice voice-toggle" :class="{ on: voiceOn }" :aria-label="$t(voiceOn ? 'tiles.say.voiceOn' : 'tiles.say.voiceOff')" :aria-pressed="voiceOn" @click="toggleVoice">
        <q-icon :name="voiceOn ? 'record_voice_over' : 'voice_over_off'" />
      </button>
      <button
        v-for="type in available"
        :key="type"
        class="tile palette-tile"
        :style="{ '--cat': CATS[TILES[type].cat].color }"
        :aria-label="$t('tiles.t.' + type)"
        @click="add(type)"
        @pointerdown="(e) => down(e, { type })"
      >
        <div class="tile-body"><q-icon :name="TILES[type].icon" class="tile-icon" /></div>
        <q-tooltip v-if="!$q.platform.has.touch">{{ $t('tiles.t.' + type) }}</q-tooltip>
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import { useQuasar } from 'quasar';
import { TILES, CATS, NOTES, TILE_COLORS, makeTile, tilesFor } from './tiles.js';
import { SPEED_ICONS, DOT_COLORS, NOTE_COLORS } from './tileStyle.js';
import TileRow from './TileRow.vue';
import { tag, locOf, locAt, holds, moveTile } from './tileDrag.js';
import { haptic } from '@/lib/haptics.js';
import { canSpeak, speakNow } from '@/lib/speak.js';
import { canRecord, recordClip } from '@/lib/clip.js';
import { VOICE_PRESETS, normVoice, presetOf } from '@/lib/voiceFx.js';
import { playVoice } from '@/lib/voicePlayer.js';
import VoicePresets from '@/components/VoicePresets.vue';
import VoiceTuner from '@/components/VoiceTuner.vue';
import { useProgramStore } from '@/stores/program.js';

const props = defineProps({
  program: { type: Object, required: true }, // { rows: [[tile…]…] }, edited in place
  canProgram: { type: Function, required: true },
  ports: { type: Object, required: true }, // { motor: ['A'…], sensor: ['1'…], usual: (p) => port }
  running: { type: String, default: null }, // id of the tile that runs now
});
const emit = defineEmits(['change']);
const { t } = useI18n();
const $q = useQuasar();

const available = computed(() => tilesFor(props.canProgram));

// ---- the tiles speak: a tapped tile says what it is and how it is set (for children who can't read)
const programStore = useProgramStore();
const voiceAvailable = canSpeak();
const voiceOn = computed(() => voiceAvailable && programStore.settings.tileVoice !== false);
function toggleVoice() {
  programStore.settings.tileVoice = !voiceOn.value;
  speakNow(t(voiceOn.value ? 'tiles.say.voiceOn' : 'tiles.say.voiceOff'));
}
const COLOR_WORDS = { 1: 'black', 2: 'blue', 3: 'green', 4: 'yellow', 5: 'red', 6: 'white' };
// how a count is said depends on the tile: wheel turns, quarter turns, seconds, times
const COUNT_UNIT = { forward: 'turns', back: 'turns', slide: 'turns', motor: 'turns', left: 'times', right: 'times', wait: 'secs', repeat: 'times' };
function paramWords(type, p, v) {
  switch (p.kind) {
    case 'speed': return t(`tiles.say.speed${v}`);
    case 'dir': return t(v > 0 ? 'tiles.say.cw' : 'tiles.say.ccw');
    case 'side': return t(v > 0 ? 'tiles.say.toRight' : 'tiles.say.toLeft');
    case 'motorPort': return t('tiles.say.motor', { p: props.ports.motor[v] });
    case 'port': return t('tiles.say.port', { p: props.ports.sensor[v] });
    case 'color': return t('colors.' + COLOR_WORDS[v]);
    case 'note': return noteNames.value[NOTES.indexOf(v)];
    case 'sound': return t('tiles.say.sound', { n: v });
    case 'clip': return '';
    case 'voice': return v ? t('voice.presets.' + (presetOf(v) ?? 'custom')) : '';
    default: return COUNT_UNIT[type] ? t('tiles.say.' + COUNT_UNIT[type], v) : String(v);
  }
}
const tileWords = (tile) => [t('tiles.t.' + tile.type), ...TILES[tile.type].params.map((p) => paramWords(tile.type, p, tile[p.key]))].filter(Boolean).join(', ');
const say = (text) => voiceOn.value && speakNow(text);

// ---- "my sound": recording into the selected tile
const recording = ref(null); // { stop, done } while the microphone is on
async function toggleRecord() {
  if (recording.value) return recording.value.stop();
  const tile = selected.value;
  try {
    globalThis.speechSynthesis?.cancel?.();
    recording.value = await recordClip();
    haptic('press');
    const url = await recording.value.done;
    if (url) {
      tile.clip = url;
      changed();
      listen(url, tile.voice);
    }
  } catch (e) {
    $q.notify({ type: 'negative', message: t('tiles.micError', { msg: e.message }) });
  } finally {
    recording.value = null;
  }
}
let preview = null;
function listen(url, voice) {
  preview?.stop();
  preview = playVoice(url, voice);
}
const tuning = ref(false);
function pickVoice(id) {
  const tile = selected.value;
  const { icon, ...v } = VOICE_PRESETS[id];
  tile.voice = normVoice(v);
  changed();
  say(t('voice.presets.' + id));
  if (tile.clip) listen(tile.clip, tile.voice);
}
onBeforeUnmount(() => {
  recording.value?.stop();
  preview?.stop();
});
const selected = ref(null);
const selectedRow = ref(null);
// where the next tile goes: { list, index }
const cursor = ref(null);
const lastRow = () => props.program.rows[props.program.rows.length - 1];

function setCursor(list, index) {
  cursor.value = { list, index };
  selected.value = null;
  selectedRow.value = null;
}
function select(tile, list, i) {
  say(tileWords(tile));
  selected.value = tile;
  selectedRow.value = null;
  cursor.value = { list, index: i + 1 };
}
function selectRow(r) {
  selectedRow.value = r;
  selected.value = null;
  cursor.value = { list: props.program.rows[r], index: 0 };
}
function clearSelection() {
  selected.value = null;
  selectedRow.value = null;
}
// a new program (another project): put the cursor at the end of the last row
watch(
  () => props.program,
  () => {
    clearSelection();
    cursor.value = { list: lastRow(), index: lastRow().length };
  },
  { immediate: true },
);

const changed = () => emit('change');

function add(type) {
  const tile = makeTile(type, { usualPort: props.ports.usual });
  let { list, index } = cursor.value ?? {};
  if (!list || !inProgram(list)) [list, index] = [lastRow(), lastRow().length];
  list.splice(Math.min(index, list.length), 0, tile);
  say(tileWords(tile));
  selected.value = tile;
  selectedRow.value = null;
  // after a loop tile, the next tiles go inside it
  cursor.value = tile.body ? { list: tile.body, index: 0 } : { list, index: list.indexOf(tile) + 1 };
  changed();
}

/** The list that holds `tile`, searched through loop bodies. */
function findList(tile, lists = props.program.rows) {
  for (const list of lists) {
    if (list.includes(tile)) return list;
    const inner = findList(tile, list.filter((x) => x.body).map((x) => x.body));
    if (inner) return inner;
  }
  return null;
}
const inProgram = (list) => props.program.rows.includes(list) || isBody(list, props.program.rows);
function isBody(list, lists) {
  return lists.some((l) => l.some((x) => x.body && (x.body === list || isBody(list, [x.body]))));
}

function set(key, value) {
  selected.value[key] = value;
  const p = TILES[selected.value.type].params.find((x) => x.key === key);
  say(paramWords(selected.value.type, p, value));
  changed();
}
function move(d) {
  const tile = selected.value;
  const list = findList(tile);
  const i = list.indexOf(tile);
  const j = i + d;
  if (j < 0 || j >= list.length) return;
  list.splice(i, 1);
  list.splice(j, 0, tile);
  cursor.value = { list, index: j + 1 };
  changed();
}
function remove() {
  const tile = selected.value;
  const list = findList(tile);
  const i = list.indexOf(tile);
  list.splice(i, 1);
  selected.value = null;
  cursor.value = { list, index: i };
  changed();
}
function addRow() {
  props.program.rows.push([]);
  setCursor(lastRow(), 0);
  changed();
}
function removeRow() {
  props.program.rows.splice(selectedRow.value, 1);
  selectedRow.value = null;
  cursor.value = { list: lastRow(), index: lastRow().length };
  changed();
}

// ---- drag and drop: move a tile (a loop with what's inside) or bring a new one from the palette.
// The mouse drags at once; a finger first holds the tile for a moment, so swiping still scrolls.
const root = ref(null);
const script = ref(null);
const drag = ref(null); // { tile | type, el, x0, y0, x, y, touch, started, ghost, dx, dy }
const dropAt = ref(null);
const HOLD_MS = 280;
const SLOP = 8;
let holdTimer = null;
let scrollTimer = null;

function downOnTile(e) {
  const el = e.target.closest('[data-tl]');
  const loc = el && locOf(el);
  if (loc?.kind !== 'tile') return; // the flag, the + and the loop's end don't move
  down(e, { tile: loc.tile }, el.classList.contains('loop-head') ? el.parentElement : el);
}

function down(e, what, el = e.currentTarget) {
  if (e.button > 0 || drag.value) return;
  drag.value = { ...what, el, id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', started: false };
  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('touchmove', blockScroll, { passive: false });
  if (drag.value.touch) holdTimer = setTimeout(begin, HOLD_MS);
}
// only the finger that started the drag moves it: a second finger is ignored
const other = (e) => e.pointerId !== undefined && e.pointerId !== drag.value?.id;
function onMove(e) {
  const d = drag.value;
  if (!d || other(e)) return;
  d.x = e.clientX;
  d.y = e.clientY;
  if (!d.started) {
    if (Math.hypot(d.x - d.x0, d.y - d.y0) < SLOP) return;
    if (d.touch) return cancelDrag(); // moved before the hold: the finger scrolls
    begin();
  }
  e.preventDefault();
  moveGhost();
  dropAt.value = target(d.x, d.y);
}
function begin() {
  const d = drag.value;
  if (!d || d.started) return;
  d.started = true;
  haptic('press');
  const r = d.el.getBoundingClientRect();
  d.dx = d.x - r.left;
  d.dy = d.y - r.top;
  const ghost = d.el.cloneNode(true);
  ghost.classList.add('drag-ghost');
  ghost.removeAttribute('data-tl');
  ghost.querySelectorAll('[data-tl]').forEach((n) => n.removeAttribute('data-tl'));
  Object.assign(ghost.style, { width: `${r.width}px`, height: `${r.height}px` });
  root.value.appendChild(ghost);
  d.ghost = ghost;
  moveGhost();
  dropAt.value = target(d.x, d.y);
  scrollTimer = setInterval(autoScroll, 30);
}
function moveGhost() {
  const d = drag.value;
  if (d?.ghost) d.ghost.style.transform = `translate(${d.x - d.dx}px, ${d.y - d.dy}px) scale(1.08)`;
}
// a place in the program, or null: a loop can't go into itself
function target(x, y) {
  const at = locAt(x, y);
  if (!at || !inProgram(at.list)) return null;
  if (drag.value.tile && holds(drag.value.tile, at.list)) return null;
  return at;
}
// near the edges, scroll the row under the finger (sideways) and the script (up and down)
function autoScroll() {
  const d = drag.value;
  if (!d?.started) return;
  const EDGE = 48;
  const row = document.elementFromPoint(d.x, d.y)?.closest('.tile-row');
  if (row) {
    const r = row.getBoundingClientRect();
    if (d.x < r.left + EDGE) row.scrollLeft -= 12;
    else if (d.x > r.right - EDGE) row.scrollLeft += 12;
  }
  const s = script.value.getBoundingClientRect();
  if (d.y < s.top + EDGE) script.value.scrollTop -= 12;
  else if (d.y > s.bottom - EDGE) script.value.scrollTop += 12;
}
function onUp(e) {
  if (other(e)) return;
  const d = drag.value;
  if (d?.started) {
    const at = dropAt.value;
    if (at) drop(d, at);
    // the click that ends a drag must not also select or add a tile
    window.addEventListener('click', stopClick, true);
    setTimeout(() => window.removeEventListener('click', stopClick, true), 0);
  }
  cancelDrag();
}
const stopClick = (e) => e.stopPropagation();
function drop(d, at) {
  if (d.type) {
    const tile = makeTile(d.type, { usualPort: props.ports.usual });
    at.list.splice(at.index, 0, tile);
    select(tile, at.list, at.index);
    if (tile.body) cursor.value = { list: tile.body, index: 0 };
    changed();
    return;
  }
  const from = findList(d.tile);
  if (!from || !moveTile(d.tile, from, at.list, at.index)) return;
  select(d.tile, at.list, at.list.indexOf(d.tile));
  changed();
}
const onCancel = (e) => other(e) || cancelDrag();
function cancelDrag() {
  clearTimeout(holdTimer);
  clearInterval(scrollTimer);
  drag.value?.ghost?.remove();
  drag.value = null;
  dropAt.value = null;
  window.removeEventListener('pointermove', onMove);
  window.removeEventListener('pointerup', onUp);
  window.removeEventListener('pointercancel', onCancel);
  window.removeEventListener('touchmove', blockScroll);
}
// once a drag has started, the finger moves the tile, not the page
const blockScroll = (e) => drag.value?.started && e.cancelable && e.preventDefault();
onBeforeUnmount(cancelDrag);

const noteNames = computed(() => t('tiles.noteNames').split(' '));
function options(p) {
  const range = (lo, hi) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  switch (p.kind) {
    case 'clip': case 'voice': return [];
    case 'speed': return [1, 2, 3].map((value) => ({ value, icon: SPEED_ICONS[value] }));
    case 'dir': return [{ value: 1, icon: 'rotate_right' }, { value: -1, icon: 'rotate_left' }];
    case 'side': return [{ value: -1, icon: 'west' }, { value: 1, icon: 'east' }];
    case 'motorPort': return props.ports.motor.map((text, value) => ({ value, text }));
    case 'port': return props.ports.sensor.map((text, value) => ({ value, text }));
    case 'color': return TILE_COLORS.map((value) => ({ value, text: '', style: { background: DOT_COLORS[value] } }));
    case 'note': return NOTES.map((value, i) => ({ value, text: noteNames.value[i], style: { background: NOTE_COLORS[i], color: '#111' } }));
    default: return range(p.min, p.max).map((value) => ({ value, text: String(value) }));
  }
}
</script>

<style>
.tiles-root {
  height: 100%;
  min-height: 0;
  --tile: 84px;
}
@media (max-width: 599px) {
  .tiles-root {
    --tile: 64px;
  }
}
.tiles-root .script {
  padding: 8px 4px;
  min-height: 0;
}
.tile-row {
  padding: 14px 0;
  overflow-x: auto;
}
.tile-row > * {
  flex: none;
}
/* Tiles are puzzle pieces: a notch on the left, a tab on the right. Each piece
   overlaps the one before it by the tab, so a row reads as one strip. */
.tiles-root {
  --tab: calc(var(--tile) * 0.16);
  --piece: polygon(0 0, calc(100% - var(--tab)) 0, calc(100% - var(--tab)) 30%, 100% 38%, 100% 62%, calc(100% - var(--tab)) 70%,
    calc(100% - var(--tab)) 100%, 0 100%, 0 70%, var(--tab) 62%, var(--tab) 38%, 0 30%);
  --piece-first: polygon(0 0, calc(100% - var(--tab)) 0, calc(100% - var(--tab)) 30%, 100% 38%, 100% 62%, calc(100% - var(--tab)) 70%,
    calc(100% - var(--tab)) 100%, 0 100%);
}
.tile-row > * + *,
.tiles-root .loop > * + * {
  margin-left: calc(-1 * var(--tab));
}
.tiles-root .tile {
  position: relative;
  width: calc(var(--tile) + var(--tab));
  height: var(--tile);
  flex: none;
  padding: 0;
  border: 0;
  background: none;
  color: #fff;
  cursor: pointer;
  filter: drop-shadow(0 3px 0 rgba(0, 0, 0, 0.35));
  transition: transform 0.12s, filter 0.12s;
}
.tiles-root .tile-body {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 0 0 var(--tab);
  background: var(--cat);
  /* a lighter top edge and a darker seam on the left: pieces of one color stay apart */
  box-shadow: inset 0 3px 0 rgba(255, 255, 255, 0.22), inset 2px 0 0 rgba(0, 0, 0, 0.28);
  clip-path: var(--piece);
}
.tiles-root .tile-start .tile-body {
  clip-path: var(--piece-first);
  padding: 0;
}
.tiles-root .tile:active {
  transform: scale(0.95);
}
.tiles-root .tile-icon {
  font-size: calc(var(--tile) * 0.55);
}
.tiles-root .tile.selected {
  z-index: 2;
  filter: drop-shadow(3px 0 0 #fff) drop-shadow(-3px 0 0 #fff) drop-shadow(0 3px 0 #fff) drop-shadow(0 -3px 0 #fff);
}
.tiles-root .tile:focus-visible {
  z-index: 2;
  outline: none;
  filter: drop-shadow(3px 0 0 var(--accent)) drop-shadow(-3px 0 0 var(--accent)) drop-shadow(0 3px 0 var(--accent)) drop-shadow(0 -3px 0 var(--accent));
}
.tiles-root .tile.running {
  z-index: 3;
  transform: translateY(-6px);
  filter: drop-shadow(0 0 3px var(--accent)) drop-shadow(0 0 14px var(--accent));
}
.tile-badge {
  position: absolute;
  left: calc(var(--tab) + 4px);
  right: calc(var(--tab) + 4px);
  bottom: 4px;
  gap: 3px;
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 700;
  line-height: 16px;
  background: rgba(0, 0, 0, 0.35);
}
.tile-badge .dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.7);
}
/* where the next tile goes: a ghost piece */
.tiles-root .slot {
  width: calc(var(--tile) * 0.6 + var(--tab));
  filter: none;
  color: var(--muted, #999);
  font-size: 24px;
}
.tiles-root .slot .tile-body {
  background: rgba(128, 128, 128, 0.18);
  box-shadow: none;
}
.tiles-root .slot.active {
  color: #111;
  filter: drop-shadow(0 0 10px var(--accent-glow, rgba(198, 255, 61, 0.5)));
}
.tiles-root .slot.active .tile-body {
  background: var(--accent);
}
/* drag and drop */
.tiles-root {
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
.tiles-root.is-dragging,
.tiles-root.is-dragging * {
  cursor: grabbing !important;
}
.tiles-root .tile.dragging,
.tiles-root .loop.dragging {
  opacity: 0.3;
}
.tiles-root .drag-ghost {
  position: fixed;
  left: 0;
  top: 0;
  margin: 0;
  z-index: 9999;
  pointer-events: none;
  opacity: 0.92;
  transition: none;
  filter: drop-shadow(0 10px 14px rgba(0, 0, 0, 0.5));
}
/* the gap that opens where the tile will land */
.tiles-root .drop-gap {
  width: calc(var(--tile) * 0.6 + var(--tab));
  pointer-events: auto;
}
/* an empty loop: its slot pulses, "put tiles here" */
.tiles-root .slot.empty {
  color: var(--cat);
  animation: loop-empty 1.2s ease-in-out infinite;
}
.tiles-root .slot.empty .tile-body {
  background: rgba(128, 128, 128, 0.18);
  outline: 2px dashed var(--cat);
  outline-offset: -4px;
}
@keyframes loop-empty {
  50% {
    transform: scale(1.08);
    filter: drop-shadow(0 0 8px var(--cat));
  }
}
@media (prefers-reduced-motion: reduce) {
  .tiles-root .slot.empty {
    animation: none;
  }
}
/* a loop: its tiles sit inside a bracket of the loop's color (bars above and below) */
.tiles-root .loop {
  position: relative;
}
.tiles-root .loop::before,
.tiles-root .loop::after {
  content: '';
  position: absolute;
  left: 0;
  right: calc(var(--tab) * 0.5);
  height: 6px;
  background: var(--cat);
  pointer-events: none;
}
.tiles-root .loop::before {
  top: -7px;
}
.tiles-root .loop::after {
  bottom: -7px;
}
.tiles-root .loop-end {
  width: calc(var(--tile) * 0.28 + var(--tab));
  cursor: default;
}
.tiles-root .loop-end .tile-body {
  padding: 0;
}
.tiles-root .settings {
  padding: 8px 4px;
  border-top: 1px solid var(--line, rgba(128, 128, 128, 0.3));
}
.tiles-root .choice-group {
  flex-wrap: wrap;
}
.tiles-root .choice {
  min-width: 52px;
  height: 52px;
  padding: 0 10px;
  border: 1px solid rgba(128, 128, 128, 0.45);
  background: transparent;
  color: inherit;
  font-family: var(--font-mono);
  font-size: 22px;
  font-weight: 700;
  cursor: pointer;
  clip-path: var(--chamfer-sm);
}
.tiles-root .choice .q-icon {
  font-size: 28px;
}
.tiles-root .choice.on {
  outline: 3px solid var(--accent);
  outline-offset: -3px;
  background-color: var(--accent-soft);
}
.tiles-root .choice.danger {
  color: var(--stop, #ff3b5c);
  border-color: var(--stop, #ff3b5c);
}
.tiles-root .palette {
  padding: 8px 4px;
  overflow-x: auto;
  border-top: 1px solid var(--line, rgba(128, 128, 128, 0.3));
}
.tiles-root .palette > * {
  flex: none;
}
.tiles-root .palette {
  padding-top: 12px;
}
.tiles-root .choice.rec {
  color: #ff3b5c;
}
.tiles-root .choice.rec.on {
  background: #ff3b5c;
  color: #fff;
  animation: rec-blink 1s infinite;
}
@keyframes rec-blink {
  50% { opacity: 0.6; }
}
.tiles-root .voice-toggle {
  align-self: center;
}
</style>
