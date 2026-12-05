<template>
  <!-- tile programming for the youngest: rows of big pictures, read left to right -->
  <div class="tiles-root column no-wrap" @click="clearSelection">
    <div class="script col scroll">
      <div v-for="(row, r) in program.rows" :key="r" class="tile-row row no-wrap items-center">
        <div class="tile tile-start" :class="{ selected: selectedRow === r }" :style="{ '--cat': CATS.start.color }" @click.stop="selectRow(r)">
          <div class="tile-body"><q-icon name="flag" class="tile-icon" /></div>
        </div>
        <TileRow :list="row" :selected="selected" :cursor="cursor" :running="running" :ports="ports" @select="select" @slot="setCursor" />
      </div>
      <q-btn flat no-caps icon="add" :label="$t('tiles.newRow')" class="q-mt-sm" @click.stop="addRow" />
    </div>

    <!-- settings of the selected tile: big buttons, no words -->
    <div v-if="selected || selectedRow != null" class="settings row items-center q-gutter-sm" @click.stop>
      <template v-if="selected">
        <div v-for="p in TILES[selected.type].params" :key="p.key" class="row no-wrap q-gutter-xs choice-group">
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
      <button v-for="type in available" :key="type" class="tile palette-tile" :style="{ '--cat': CATS[TILES[type].cat].color }" :aria-label="$t('tiles.t.' + type)" @click="add(type)">
        <div class="tile-body"><q-icon :name="TILES[type].icon" class="tile-icon" /></div>
        <q-tooltip v-if="!$q.platform.has.touch">{{ $t('tiles.t.' + type) }}</q-tooltip>
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { TILES, CATS, NOTES, TILE_COLORS, makeTile, tilesFor } from './tiles.js';
import { SPEED_ICONS, DOT_COLORS, NOTE_COLORS } from './tileStyle.js';
import TileRow from './TileRow.vue';

const props = defineProps({
  program: { type: Object, required: true }, // { rows: [[tile…]…] }, edited in place
  canProgram: { type: Function, required: true },
  ports: { type: Object, required: true }, // { motor: ['A'…], sensor: ['1'…], usual: (p) => port }
  running: { type: String, default: null }, // id of the tile that runs now
});
const emit = defineEmits(['change']);
const { t } = useI18n();

const available = computed(() => tilesFor(props.canProgram));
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

const noteNames = computed(() => t('tiles.noteNames').split(' '));
function options(p) {
  const range = (lo, hi) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  switch (p.kind) {
    case 'speed': return [1, 2, 3].map((value) => ({ value, icon: SPEED_ICONS[value] }));
    case 'dir': return [{ value: 1, icon: 'rotate_right' }, { value: -1, icon: 'rotate_left' }];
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
</style>
