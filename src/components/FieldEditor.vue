<template>
  <!-- the simulator's field: draw lines, walls, crates, colored spots, where robot 1 starts -->
  <q-dialog :model-value="modelValue" maximized transition-show="fade" transition-hide="fade" @update:model-value="emit('update:modelValue', $event)" @show="open">
    <q-card class="field-editor column no-wrap">
      <q-card-section class="row items-center no-wrap q-py-sm">
        <div class="text-h6 ellipsis">{{ $t('field.title') }}</div>
        <q-space />
        <q-btn flat round icon="undo" :disable="!history.length" :aria-label="$t('field.undo')" :title="$t('field.undo')" @click="undo" />
        <q-btn flat round icon="more_vert" :aria-label="$t('common.more')">
          <q-menu auto-close>
            <q-list style="min-width: 220px">
              <q-item clickable @click="toggleOval">
                <q-item-section avatar><q-icon :name="field.oval ? 'check_box' : 'check_box_outline_blank'" /></q-item-section>
                <q-item-section>{{ $t('field.oval') }}</q-item-section>
              </q-item>
              <q-item clickable @click="clearAll">
                <q-item-section avatar><q-icon name="delete_sweep" /></q-item-section>
                <q-item-section>{{ $t('field.clear') }}</q-item-section>
              </q-item>
              <q-item clickable @click="standard">
                <q-item-section avatar><q-icon name="restart_alt" /></q-item-section>
                <q-item-section>{{ $t('field.standard') }}</q-item-section>
              </q-item>
              <q-separator />
              <q-item clickable @click="saveFile">
                <q-item-section avatar><q-icon name="download" /></q-item-section>
                <q-item-section>{{ $t('field.save') }}</q-item-section>
              </q-item>
              <q-item clickable @click="fileInput.click()">
                <q-item-section avatar><q-icon name="upload_file" /></q-item-section>
                <q-item-section>{{ $t('field.open') }}</q-item-section>
              </q-item>
              <q-item clickable @click="shareLink">
                <q-item-section avatar><q-icon name="link" /></q-item-section>
                <q-item-section>{{ $t('field.link') }}</q-item-section>
              </q-item>
            </q-list>
          </q-menu>
        </q-btn>
        <q-btn flat :label="$t('common.cancel')" v-close-popup />
        <q-btn unelevated color="primary" icon="check" :label="$t('field.done')" @click="done" />
      </q-card-section>

      <!-- tools: big pictures for children -->
      <div class="tools row no-wrap items-center q-px-md q-gutter-sm">
        <button v-for="tl in TOOLS" :key="tl.id" class="tool" :class="{ on: tool === tl.id }" :aria-label="$t('field.tools.' + tl.id)" :title="$t('field.tools.' + tl.id)" :aria-pressed="tool === tl.id" @click="tool = tl.id">
          <q-icon :name="tl.icon" />
        </button>
        <template v-if="tool === 'spot'">
          <q-separator vertical />
          <button v-for="c in SPOT_COLORS" :key="c" class="tool swatch" :class="{ on: color === c }" :style="{ '--sw': SPOT_PAINT[c] }" :aria-label="$t('colors.' + COLOR_WORDS[c])" @click="color = c" />
        </template>
      </div>
      <div class="text-caption text-grey q-px-md q-pt-xs">{{ $t('field.hint.' + tool) }}</div>

      <div ref="box" class="col canvas-box q-pa-md">
        <canvas ref="canvas" :style="{ width: cssW + 'px', height: cssH + 'px' }" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" />
      </div>
      <input ref="fileInput" type="file" accept=".zibrick,.json,application/json" hidden @change="openFile" />
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref, reactive, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import { useQuasar, copyToClipboard } from 'quasar';
import { emptyField, normField, eraseAt, simplify, FIELD_W, FIELD_H, SPOT_COLORS, LIMITS } from '@/lib/fieldMap.js';
import { drawField, SPOT_PAINT } from '@/lib/fieldDraw.js';
import { useSimFieldStore } from '@/stores/simField.js';
import { useThemeStore } from '@/stores/theme.js';

defineProps({ modelValue: Boolean });
const emit = defineEmits(['update:modelValue']);
const { t } = useI18n();
const $q = useQuasar();
const store = useSimFieldStore();
const theme = useThemeStore();

const TOOLS = [
  { id: 'line', icon: 'gesture' },
  { id: 'wall', icon: 'crop_square' },
  { id: 'crate', icon: 'inventory_2' },
  { id: 'spot', icon: 'circle' },
  { id: 'start', icon: 'smart_toy' },
  { id: 'erase', icon: 'backspace' },
];
const COLOR_WORDS = { 1: 'black', 2: 'blue', 3: 'green', 4: 'yellow', 5: 'red', 6: 'white' };
const COLORS = {
  dark: { bg: '#05050a', grid: 'rgba(0,229,255,0.09)', line: '#3a3a48', wall: '#00e5ff' },
  light: { bg: '#f4f1e8', grid: 'rgba(0,0,0,0.06)', line: '#222', wall: '#8d6e63' },
};

const field = reactive(emptyField());
const tool = ref('line');
const color = ref(3);
const history = ref([]);
const canvas = ref(null);
const box = ref(null);
const fileInput = ref(null);
const cssW = ref(600);
const cssH = ref(400);

const load = (f) => Object.assign(field, JSON.parse(JSON.stringify(f)));
function open() {
  load(store.saved.field ?? { ...emptyField(), oval: true });
  history.value = [];
  fit();
  window.addEventListener('resize', fit);
}
onBeforeUnmount(() => window.removeEventListener('resize', fit));

function fit() {
  const b = box.value;
  if (!b) return;
  const w = b.clientWidth - 32;
  const h = b.clientHeight - 32;
  cssW.value = Math.max(200, Math.min(w, (h * FIELD_W) / FIELD_H));
  cssH.value = (cssW.value * FIELD_H) / FIELD_W;
  requestAnimationFrame(draw);
}

function remember() {
  history.value.push(JSON.stringify(field));
  if (history.value.length > 40) history.value.shift();
}
function undo() {
  const last = history.value.pop();
  if (last) load(JSON.parse(last));
  draw();
}

// ---- drawing on the canvas, in field cm
let preview = null; // what the pointer is making: { kind, … }
function draw() {
  const c = canvas.value;
  if (!c) return;
  const dpr = window.devicePixelRatio || 1;
  c.width = Math.round(cssW.value * dpr);
  c.height = Math.round(cssH.value * dpr);
  const g = c.getContext('2d');
  const col = COLORS[theme.dark ? 'dark' : 'light'];
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = col.bg;
  g.fillRect(0, 0, c.width, c.height);
  const k = (cssW.value / FIELD_W) * dpr;
  g.setTransform(k, 0, 0, k, 0, 0);
  g.strokeStyle = col.grid;
  g.lineWidth = 0.5;
  g.beginPath();
  for (let x = 20; x < FIELD_W; x += 20) g.moveTo(x, 0), g.lineTo(x, FIELD_H);
  for (let y = 20; y < FIELD_H; y += 20) g.moveTo(0, y), g.lineTo(FIELD_W, y);
  g.stroke();
  const shown = preview ? { ...field, ...previewParts() } : field;
  drawField(g, shown, { col, dark: theme.dark, showStart: true, accent: theme.accent });
  g.strokeStyle = col.wall;
  g.lineWidth = 2;
  g.strokeRect(1, 1, FIELD_W - 2, FIELD_H - 2);
}
function previewParts() {
  const p = preview;
  if (p.kind === 'line') return { lines: [...field.lines, p.pts] };
  if (p.kind === 'wall') return { walls: [...field.walls, rectOf(p)] };
  if (p.kind === 'spot') return { spots: [...field.spots, spotOf(p)] };
  if (p.kind === 'start') return { start: startOf(p) };
  return {};
}

const at = (e) => {
  const r = canvas.value.getBoundingClientRect();
  return { x: Math.max(0, Math.min(FIELD_W, ((e.clientX - r.left) / r.width) * FIELD_W)), y: Math.max(0, Math.min(FIELD_H, ((e.clientY - r.top) / r.height) * FIELD_H)) };
};
const rectOf = (p) => {
  let x = Math.min(p.x0, p.x1);
  let y = Math.min(p.y0, p.y1);
  let w = Math.abs(p.x1 - p.x0);
  let h = Math.abs(p.y1 - p.y0);
  // a wall is at least 4 cm thick: a quick stroke makes a thin wall, not nothing
  if (w < 4) (x -= (4 - w) / 2), (w = 4);
  if (h < 4) (y -= (4 - h) / 2), (h = 4);
  return { x: Math.max(0, x), y: Math.max(0, y), w, h };
};
const spotOf = (p) => ({ x: p.x0, y: p.y0, r: Math.max(8, Math.min(60, Math.hypot(p.x1 - p.x0, p.y1 - p.y0))), c: color.value });
const startOf = (p) => {
  const moved = Math.hypot(p.x1 - p.x0, p.y1 - p.y0) > 4;
  return { x: Math.max(8, Math.min(FIELD_W - 8, p.x0)), y: Math.max(8, Math.min(FIELD_H - 8, p.y0)), h: moved ? Math.round((Math.atan2(p.y1 - p.y0, p.x1 - p.x0) * 180) / Math.PI) : field.start?.h ?? 0 };
};

function down(e) {
  const p = at(e);
  canvas.value.setPointerCapture(e.pointerId);
  if (tool.value === 'erase') {
    remember();
    if (!eraseAt(field, p.x, p.y)) history.value.pop();
    preview = { kind: 'erase' };
  } else if (tool.value === 'crate') {
    if (field.crates.length >= LIMITS.crates) return full();
    remember();
    field.crates.push({ x: Math.max(0, Math.min(FIELD_W - 24, p.x - 12)), y: Math.max(0, Math.min(FIELD_H - 24, p.y - 12)), w: 24, h: 24 });
  } else if (tool.value === 'line') {
    if (field.lines.length >= LIMITS.lines) return full();
    preview = { kind: 'line', pts: [p.x, p.y] };
  } else {
    if (tool.value === 'wall' && field.walls.length >= LIMITS.walls) return full();
    if (tool.value === 'spot' && field.spots.length >= LIMITS.spots) return full();
    preview = { kind: tool.value, x0: p.x, y0: p.y, x1: p.x, y1: p.y };
  }
  draw();
}
function move(e) {
  if (!preview) return;
  const p = at(e);
  if (preview.kind === 'erase') {
    remember();
    if (!eraseAt(field, p.x, p.y)) history.value.pop();
  } else if (preview.kind === 'line') {
    const n = preview.pts.length;
    if (Math.hypot(p.x - preview.pts[n - 2], p.y - preview.pts[n - 1]) >= 1.5) preview.pts.push(p.x, p.y);
  } else Object.assign(preview, { x1: p.x, y1: p.y });
  draw();
}
function up() {
  const p = preview;
  preview = null;
  if (!p || p.kind === 'erase') return draw();
  remember();
  if (p.kind === 'line') field.lines.push(simplify(p.pts.map((v) => Math.round(v * 10) / 10)));
  else if (p.kind === 'wall') field.walls.push(rectOf(p));
  else if (p.kind === 'spot') field.spots.push(spotOf(p));
  else if (p.kind === 'start') field.start = startOf(p);
  draw();
}
const full = () => $q.notify({ message: t('field.full') });

function toggleOval() {
  remember();
  field.oval = !field.oval;
  draw();
}
function clearAll() {
  remember();
  load(emptyField());
  draw();
}
function standard() {
  remember();
  load({ ...emptyField(), oval: true });
  draw();
}

function done() {
  store.set(normField(JSON.parse(JSON.stringify(field))));
  emit('update:modelValue', false);
}

function saveFile() {
  store.set(normField(JSON.parse(JSON.stringify(field))));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([store.fileOf()], { type: 'application/json' }));
  a.download = `zibrick-field-${new Date().toISOString().slice(0, 10)}.zibrick`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function openFile(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  const f = store.parseFile(await file.text());
  if (!f) return $q.notify({ type: 'negative', message: t('field.badFile') });
  remember();
  load(f);
  draw();
}
async function shareLink() {
  store.set(normField(JSON.parse(JSON.stringify(field))));
  const url = await store.link();
  if (navigator.share && $q.platform.is.mobile) navigator.share({ url }).catch(() => {});
  else copyToClipboard(url).then(() => $q.notify({ type: 'positive', message: t('field.linkCopied') }));
}
</script>

<style scoped>
.field-editor {
  height: 100%;
}
.canvas-box {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 0;
}
canvas {
  touch-action: none;
  border: 1px solid var(--line, rgba(128, 128, 128, 0.4));
  cursor: crosshair;
}
.tools {
  overflow-x: auto;
}
.tool {
  flex: none;
  min-width: 52px;
  height: 52px;
  border: 1px solid rgba(128, 128, 128, 0.45);
  background: transparent;
  color: inherit;
  cursor: pointer;
  clip-path: var(--chamfer-sm);
}
.tool .q-icon {
  font-size: 28px;
}
.tool.on {
  outline: 3px solid var(--accent);
  outline-offset: -3px;
  background-color: var(--accent-soft);
}
.tool.swatch {
  min-width: 44px;
  background: var(--sw);
}
</style>
