<template>
  <!-- one control of "My remote": what it looks like, which keys and gamepad parts work it, which motors it drives -->
  <q-dialog v-model="model" :maximized="$q.screen.lt.sm">
    <q-card v-if="c" class="editor">
      <q-card-section class="row items-center no-wrap">
        <div class="text-h6">{{ $t('controls.editTitle') }}</div>
        <q-space />
        <q-btn :aria-label="$t('common.close')" flat round dense icon="close" v-close-popup />
      </q-card-section>

      <q-card-section class="q-gutter-md">
        <q-btn-toggle
          v-model="c.type"
          class="types"
          spread
          no-caps
          unelevated
          toggle-color="primary"
          :options="types.map((v) => ({ value: v, label: $t('controls.types.' + v), icon: TYPE_ICONS[v] }))"
        />
        <q-input v-model="c.label" dense outlined maxlength="30" :label="$t('controls.label')" />
        <div class="row items-center q-gutter-sm">
          <span class="text-caption">{{ $t('controls.color') }}</span>
          <button
            v-for="(css, name) in CONTROL_COLORS"
            :key="name"
            type="button"
            class="swatch"
            :class="{ on: c.color === name }"
            :style="{ background: css }"
            :aria-label="name"
            :aria-pressed="c.color === name"
            @click="c.color = name"
          />
        </div>
        <div v-if="c.type === 'slider'" class="row q-gutter-md">
          <q-toggle v-model="c.spring" :label="$t('controls.spring')" />
          <q-toggle v-model="c.horizontal" :label="$t('controls.horizontal')" />
        </div>
        <div v-if="c.type === 'slider'" class="row items-start q-gutter-sm">
          <q-input :model-value="c.min" type="number" dense outlined :label="$t('controls.min')" style="width: 110px" @change="(e) => setRange('min', e.target.value)" />
          <q-input :model-value="c.max" type="number" dense outlined :label="$t('controls.max')" style="width: 110px" @change="(e) => setRange('max', e.target.value)" />
          <div class="text-caption text-grey col-grow" style="min-width: 160px">{{ $t('controls.rangeHint') }}</div>
        </div>
        <q-select
          v-if="c.type === 'tilt'"
          v-model="c.robot"
          :options="tiltRobots.map((value) => ({ value, label: controls.hubLabel(value) }))"
          emit-value
          map-options
          dense
          outlined
          :label="$t('controls.tiltRobot')"
          :hint="$t('controls.tiltHint')"
        />
        <q-input
          v-if="!DISPLAY_TYPES.includes(c.type) && c.type !== 'program' && conn.can('remote')"
          v-model="c.param"
          dense
          outlined
          maxlength="30"
          :label="$t('controls.param')"
          :hint="paramClash ? $t('controls.paramClash') : $t('controls.paramHint')"
          :error="paramClash"
        />
        <template v-if="c.type === 'program'">
          <q-select
            v-model="c.program"
            :options="programNames"
            dense
            outlined
            :label="$t('controls.program')"
            :hint="$t('controls.programHint')"
          />
          <div v-if="!programNames.length" class="text-caption text-warning">{{ $t('controls.noPrograms') }}</div>
        </template>
        <q-input
          v-if="c.type === 'cycle'"
          :model-value="c.positions.join(', ')"
          dense
          outlined
          :label="$t('controls.positions')"
          :hint="$t('controls.positionsHint')"
          @change="(e) => setPositions(e.target.value)"
        />
      </q-card-section>

      <q-separator v-if="!DISPLAY_TYPES.includes(c.type)" />
      <q-card-section v-if="!DISPLAY_TYPES.includes(c.type)">
        <div class="text-subtitle1 q-mb-sm">{{ $t('controls.bindings') }}</div>
        <div class="row items-center q-gutter-sm">
          <template v-if="c.type === 'slider'">
            <BindButton :label="$t('controls.keyPlus')" :value="keyName(c.keys.plus)" :waiting="isLearning('plus')" @learn="controls.learn(c.id, 'plus')" @clear="delete c.keys.plus" />
            <BindButton :label="$t('controls.keyMinus')" :value="keyName(c.keys.minus)" :waiting="isLearning('minus')" @learn="controls.learn(c.id, 'minus')" @clear="delete c.keys.minus" />
          </template>
          <BindButton v-else :label="$t('controls.key')" :value="keyName(c.keys.key)" :waiting="isLearning('key')" @learn="controls.learn(c.id, 'key')" @clear="delete c.keys.key" />
          <BindButton :label="$t('controls.gamepad')" :value="padName" :waiting="isLearning('pad')" @learn="controls.learn(c.id, 'pad')" @clear="c.pad = null" />
        </div>
        <div v-if="controls.learning" class="text-caption text-primary q-mt-sm">
          {{ controls.learning.what === 'pad' ? (c.type === 'slider' ? $t('controls.waitAxis') : $t('controls.waitButton')) : $t('controls.waitKey') }}
        </div>
      </q-card-section>

      <q-separator v-if="c.type !== 'program' && !DISPLAY_TYPES.includes(c.type)" />
      <q-card-section v-if="c.type !== 'program' && !DISPLAY_TYPES.includes(c.type)">
        <div class="text-subtitle1 q-mb-sm">{{ $t('controls.outputs') }}</div>
        <div v-if="!c.outputs.length" class="text-caption text-grey q-mb-sm">{{ $t('controls.noOutputs') }}</div>
        <div v-for="(o, i) in c.outputs" :key="i" class="out q-mb-md">
          <div class="row items-center q-gutter-sm">
            <q-select v-model="o.hub" :options="hubOptions" emit-value map-options dense outlined :label="$t('controls.hub')" class="col-grow" style="min-width: 150px" @update:model-value="fixOutput(o)" />
            <q-select v-model="o.port" :options="portOptions(o.hub)" emit-value map-options dense outlined :label="$t('controls.port')" style="min-width: 90px" />
            <q-btn flat round dense icon="delete" :aria-label="$t('controls.removeOutput')" @click="c.outputs.splice(i, 1)" />
          </div>
          <div class="row items-center q-gutter-sm q-mt-xs">
            <q-select v-model="o.mode" :options="modeOptions(o)" emit-value map-options dense outlined :label="$t('controls.mode')" style="min-width: 170px" />
            <q-toggle :model-value="o.dir < 0" :label="$t('controls.reverse')" @update:model-value="(v) => (o.dir = v ? -1 : 1)" />
          </div>
          <div class="row items-center q-gutter-md q-mt-xs">
            <div class="col-grow" style="min-width: 160px">
              <div class="text-caption">{{ $t('controls.power', { v: o.power }) }}</div>
              <q-slider v-model="o.power" :min="10" :max="100" :step="5" />
            </div>
            <q-input v-if="o.mode !== 'speed'" v-model.number="o.angle" type="number" dense outlined :label="o.mode === 'step' ? $t('controls.stepAngle') : $t('controls.maxAngle')" style="width: 130px" suffix="°" />
            <q-select v-if="o.mode === 'speed'" v-model="o.ramp" :options="RAMPS.map((v) => ({ value: v, label: v ? $t('controls.rampS', { v }) : $t('controls.rampOff') }))" emit-value map-options dense outlined :label="$t('controls.ramp')" style="width: 140px" />
            <q-btn v-if="o.mode === 'angle' && controls.hubConnected(o.hub)" outline dense no-caps icon="my_location" :label="$t('controls.setZero')" @click="controls.setZero(o.hub, o.port)" />
          </div>
        </div>
        <q-btn outline no-caps icon="add" :label="$t('controls.addOutput')" @click="addOutput" />
      </q-card-section>

      <q-card-actions align="between">
        <q-btn flat no-caps color="negative" icon="delete" :label="$t('controls.removeControl')" @click="removeIt" />
        <q-btn unelevated no-caps color="primary" :label="$t('controls.done')" v-close-popup />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { useControlsStore } from '@/stores/controls.js';
import { useProgramStore } from '@/stores/program.js';
import { useConnectionStore } from '@/stores/connection.js';
import { CONTROL_TYPES, DISPLAY_TYPES, TACHO_MODES, output } from '@/lib/controls.js';
import BindButton from './BindButton.vue';
import { CONTROL_COLORS, TYPE_ICONS, keyName } from './colors.js';

const props = defineProps({ id: { type: String, default: null } });
const model = defineModel({ type: Boolean });
const $q = useQuasar();
const { t } = useI18n();
const controls = useControlsStore();
const program = useProgramStore();
const conn = useConnectionStore();
const paramClash = computed(() => !!c.value?.param && controls.scheme.controls.some((k) => k !== c.value && k.param === c.value.param));
// a new min or max; a range turned upside down is not taken
function setRange(which, text) {
  const v = Number(text);
  if (!Number.isFinite(v) || text === '') return;
  const next = { min: c.value.min, max: c.value.max, [which]: Math.max(-100000, Math.min(100000, v)) };
  if (next.min < next.max) Object.assign(c.value, next);
}
// "Tilt" only when a robot of this remote has a tilt sensor (or the control already is one)
const tiltRobots = computed(() => controls.tiltSlots);
const types = computed(() => CONTROL_TYPES.filter((v) => v !== 'tilt' || tiltRobots.value.length || c.value?.type === 'tilt'));
const programNames = computed(() => Object.keys(program.projects).sort((a, b) => a.localeCompare(b)));
const RAMPS = [0, 0.5, 1, 2, 3];

const c = computed(() => controls.scheme?.controls.find((k) => k.id === props.id) ?? null);
const isLearning = (what) => controls.learning?.id === props.id && controls.learning.what === what;
const padName = computed(() => {
  const p = c.value?.pad;
  if (!p) return '';
  return p.axis != null ? t('controls.padAxis', { n: p.axis }) : t('controls.padButton', { n: p.button });
});
const hubOptions = computed(() => controls.hubSlots.map((value) => ({ value, label: controls.hubLabel(value) })));
const portOptions = (hub) => controls.portsOf(hub).map((label, value) => ({ value, label }));
function modeOptions(o) {
  return ['speed', 'angle', 'step']
    .filter((m) => (m !== 'step' || c.value.type !== 'slider') && (!TACHO_MODES.includes(m) || controls.canTacho(o.hub)))
    .map((value) => ({ value, label: t('controls.modes.' + value) }));
}
// another hub: a port it has, a mode it can do
function fixOutput(o) {
  if (o.port >= controls.portsOf(o.hub).length) o.port = 0;
  if (!modeOptions(o).some((m) => m.value === o.mode)) o.mode = 'speed';
}
function addOutput() {
  const used = new Set(c.value.outputs.filter((o) => o.hub === 1).map((o) => o.port));
  const port = Math.max(0, controls.portsOf(1).findIndex((_, i) => !used.has(i)));
  c.value.outputs.push(output({ port, mode: c.value.type === 'cycle' && controls.canTacho(1) ? 'angle' : 'speed' }));
}
function setPositions(text) {
  const list = text.split(/[,;\s]+/).map(Number).filter((n) => Number.isFinite(n)).map((n) => Math.max(-100, Math.min(100, Math.round(n))));
  if (list.length >= 2) c.value.positions = list.slice(0, 8);
}
function removeIt() {
  model.value = false;
  controls.removeControl(props.id);
}
</script>

<style scoped>
.editor {
  width: 560px;
  max-width: 100vw;
}
.swatch {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 2px solid transparent;
  cursor: pointer;
}
.swatch.on {
  border-color: var(--q-dark-page, #fff);
  outline: 2px solid currentColor;
}
.types :deep(.q-btn) {
  padding: 4px 2px;
  font-size: 12px;
}
.out {
  border-left: 3px solid var(--line-strong);
  padding-left: 10px;
}
</style>
