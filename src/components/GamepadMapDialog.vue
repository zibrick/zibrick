<template>
  <!-- gamepad buttons → driving actions: press a button to see its action, tap an action and press a button to reassign -->
  <q-dialog v-model="model" :no-esc-dismiss="!!waiting" @show="onShow" @hide="onHide">
    <q-card class="pad-card">
      <q-card-section class="row items-center no-wrap q-pb-sm">
        <q-icon name="sports_esports" size="md" color="primary" />
        <div class="q-ml-sm col">
          <div class="text-h6">{{ $t('pad.title') }}</div>
          <div class="text-caption text-grey ellipsis">{{ pad ? shortName : $t('pad.none') }}</div>
        </div>
        <q-btn flat round dense icon="close" :aria-label="$t('common.close')" v-close-popup />
      </q-card-section>

      <q-card-section class="q-py-none">
        <div class="hint" :class="{ waiting: !!waiting }" role="status" aria-live="polite">
          <template v-if="waiting">
            <q-icon name="touch_app" class="q-mr-xs" />{{ $t('pad.waiting', { action: $t('pad.' + waiting) }) }}
          </template>
          <template v-else-if="moved">{{ moved }}</template>
          <template v-else-if="pad && !pad.standard">{{ $t('pad.unknown') }}</template>
          <template v-else>{{ $t('pad.hint') }}</template>
        </div>
      </q-card-section>

      <div class="row items-start">
        <div class="col-12 col-sm-6">
          <q-card-section class="q-pb-none">
            <GamepadDiagram
              :pad="pad"
              :map="map"
              :focus="focusButton"
              :stick="drive1.settings.gamepadStick"
              :pickable="!!waiting"
              @pick="(i) => waiting && assign(i)"
              @hover="(i) => (hoverButton = i)"
            />
          </q-card-section>
          <q-card-section class="row items-center q-gutter-sm">
            <span>{{ $t('pad.stick') }}</span>
            <q-btn-toggle
              v-model="drive1.settings.gamepadStick"
              no-caps
              unelevated
              toggle-color="primary"
              :options="[
                { label: $t('pad.stickLeft'), value: 'left' },
                { label: $t('pad.stickRight'), value: 'right' },
              ]"
            />
          </q-card-section>
        </div>
        <div class="col-12 col-sm-6">
          <q-list class="q-px-sm" dense>
            <q-item
              v-for="a in PAD_ACTIONS"
              :key="a.id"
              clickable
              :active="waiting === a.id"
              active-class="row-waiting"
              :class="{ 'row-held': heldActions.has(a.id) || (hoverButton != null && map[a.id] === hoverButton) }"
              @mouseenter="hoverAction = a.id"
              @mouseleave="hoverAction = null"
              :aria-label="$t('pad.' + a.id) + ': ' + nameOf(map[a.id])"
              @click="toggleWait(a.id)"
            >
              <q-item-section>{{ $t('pad.' + a.id) }}</q-item-section>
              <q-item-section v-if="a.analog && map[a.id] != null" side>
                <div class="level"><div :style="{ width: Math.round(levelOf(a.id) * 100) + '%' }" /></div>
              </q-item-section>
              <q-item-section side>
                <span class="keycap text-mono" :class="{ empty: map[a.id] == null, pulse: waiting === a.id }">
                  {{ waiting === a.id ? '…' : nameOf(map[a.id]) }}
                </span>
              </q-item-section>
              <q-item-section side>
                <q-btn
                  flat
                  round
                  dense
                  size="sm"
                  icon="backspace"
                  :disable="map[a.id] == null"
                  :aria-label="$t('pad.clear')"
                  @click.stop="setMap({ ...map, [a.id]: null })"
                >
                  <q-tooltip>{{ $t('pad.clear') }}</q-tooltip>
                </q-btn>
              </q-item-section>
            </q-item>
          </q-list>
        </div>
      </div>

      <q-card-actions class="q-px-md q-pb-md">
        <q-btn v-if="sequence" flat no-caps icon="skip_next" :label="$t('pad.skip')" @click="next" />
        <q-btn v-else flat no-caps icon="playlist_play" :label="$t('pad.all')" :disable="!pad" @click="startSequence" />
        <q-btn flat no-caps icon="restart_alt" :label="$t('pad.reset')" :disable="isDefault" @click="reset" />
        <q-space />
        <q-btn unelevated color="primary" no-caps :label="$t('common.ok')" v-close-popup />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDriveStore } from '../stores/drive.js';
import { gamepadMapping } from '../composables/useInputSources.js';
import GamepadDiagram from './GamepadDiagram.vue';
import { PAD_ACTIONS, DEFAULT_PAD_MAP, padMap, assignButton, buttonName } from '../lib/gamepadMap.js';

const model = defineModel({ type: Boolean, default: false });
const { t } = useI18n();
// the inputs are robot 1's settings, as on the Drive tab
const drive1 = useDriveStore();

const map = computed(() => padMap(drive1.settings.gamepadMap));
const isDefault = computed(() => Object.keys(DEFAULT_PAD_MAP).every((k) => map.value[k] === DEFAULT_PAD_MAP[k]));
const setMap = (m) => (drive1.settings.gamepadMap = { ...m });

const pad = ref(null); // the latest reading: { id, axes, buttons: [{ pressed, value }] }
const padId = computed(() => pad.value?.id ?? '');
const nameOf = (i) => buttonName(i, padId.value, pad.value?.standard ?? true);
const shortName = computed(() => padId.value.replace(/\s*\(.*\)\s*/g, ' ').trim().slice(0, 40));
const waiting = ref(null); // the action that gets the next button pressed
const sequence = ref(false); // going through all actions one by one
const moved = ref(''); // what the last assignment took from another action
const hoverAction = ref(null); // the row under the pointer: its button glows on the drawing
const hoverButton = ref(null); // the button under the pointer on the drawing: its row lights up
const focusButton = computed(() => {
  const a = waiting.value ?? hoverAction.value;
  return a ? map.value[a] ?? null : null;
});

const held = computed(() => (pad.value?.buttons ?? []).map((b, i) => (b.pressed ? i : -1)).filter((i) => i >= 0));
const heldActions = computed(() => new Set(PAD_ACTIONS.map((a) => a.id).filter((a) => held.value.includes(map.value[a]))));
const levelOf = (a) => {
  const b = pad.value?.buttons[map.value[a]];
  return b ? b.value || (b.pressed ? 1 : 0) : 0;
};

function toggleWait(a) {
  sequence.value = false;
  moved.value = '';
  waiting.value = waiting.value === a ? null : a;
}
function startSequence() {
  moved.value = '';
  sequence.value = true;
  waiting.value = PAD_ACTIONS[0].id;
}
function next() {
  const i = PAD_ACTIONS.findIndex((a) => a.id === waiting.value);
  const n = PAD_ACTIONS[i + 1];
  waiting.value = sequence.value && n ? n.id : null;
  if (!waiting.value) sequence.value = false;
}
function reset() {
  drive1.settings.gamepadMap = null;
  drive1.settings.gamepadStick = 'left';
  waiting.value = null;
  sequence.value = false;
  moved.value = '';
}

function assign(button) {
  const a = waiting.value;
  const was = PAD_ACTIONS.find((x) => x.id !== a && map.value[x.id] === button);
  const m = assignButton(map.value, a, button);
  setMap(m);
  moved.value = was ? t('pad.moved', { was: t('pad.' + was.id), button: nameOf(m[was.id]) }) : '';
  next();
}

// ---- reading the pads while the window is open (the pads don't drive meanwhile)
let raf = 0;
let before = []; // buttons held at the last reading: a press is a button that wasn't
function poll() {
  raf = requestAnimationFrame(poll);
  const pads = [...(navigator.getGamepads?.() ?? [])].filter((p) => p && p.connected);
  // the pad someone presses on, else the first
  const p = pads.find((x) => x.buttons.some((b) => b.pressed)) ?? pads[0];
  if (!p) return void (pad.value = null);
  pad.value = { id: p.id, standard: p.mapping === 'standard', axes: [...p.axes], buttons: p.buttons.map((b) => ({ pressed: b.pressed, value: b.value })) };
  const now = held.value;
  const pressed = now.find((i) => !before.includes(i));
  before = now;
  if (pressed != null && waiting.value) assign(pressed);
}
function onKey(e) {
  if (e.key === 'Escape' && waiting.value) {
    waiting.value = null;
    sequence.value = false;
  }
}
function onShow() {
  gamepadMapping.value = true;
  before = [];
  moved.value = '';
  raf = requestAnimationFrame(poll);
  window.addEventListener('keydown', onKey);
}
function onHide() {
  gamepadMapping.value = false;
  waiting.value = null;
  sequence.value = false;
  cancelAnimationFrame(raf);
  window.removeEventListener('keydown', onKey);
}
onBeforeUnmount(onHide);
</script>

<style scoped>
.pad-card {
  width: 820px;
  max-width: 96vw;
  max-height: 94vh;
}
.hint {
  min-height: 2.6em;
  padding: 6px 10px;
  border: 1px solid var(--line-strong, rgba(255, 255, 255, 0.2));
  font-size: 0.9rem;
}
.hint.waiting {
  border-color: var(--q-primary);
  color: var(--q-primary);
}
.row-held {
  background: color-mix(in srgb, var(--q-primary) 18%, transparent);
}
.row-waiting {
  background: color-mix(in srgb, var(--q-primary) 10%, transparent);
  outline: 1px solid var(--q-primary);
}
.keycap {
  display: inline-block;
  min-width: 4.2em;
  padding: 2px 8px;
  text-align: center;
  border: 1px solid var(--q-primary);
  color: var(--q-primary);
  font-weight: 600;
}
.keycap.empty {
  border-style: dashed;
  border-color: rgba(128, 128, 128, 0.6);
  color: grey;
}
.keycap.pulse {
  animation: pulse 0.9s ease-in-out infinite;
}
@keyframes pulse {
  50% {
    opacity: 0.35;
  }
}
.level {
  width: 48px;
  height: 6px;
  border: 1px solid rgba(128, 128, 128, 0.6);
}
.level > div {
  height: 100%;
  background: var(--q-primary);
}
@media (prefers-reduced-motion: reduce) {
  .keycap.pulse {
    animation: none;
  }
}
</style>
