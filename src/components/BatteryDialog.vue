<template>
  <!-- the battery since connecting: the sag under load and the slow drain -->
  <q-dialog v-model="model" @show="onShow" @hide="onHide">
    <q-card class="battery-card">
      <q-card-section class="row items-center no-wrap q-pb-none">
        <q-icon :name="conn.battery?.icon ?? 'battery_unknown'" size="md" :color="conn.battery?.color" />
        <div class="q-ml-sm">
          <div class="text-h6">{{ $t('battery.title') }}</div>
          <div class="text-caption text-grey">{{ fleet.many ? $t('fleet.robotN', { n: robot }) + ' · ' : '' }}{{ conn.device?.name ?? tr(conn.brick.title) }}</div>
        </div>
        <q-space />
        <div class="now text-mono" :class="'text-' + (conn.battery?.color ?? 'grey')">{{ conn.battery?.text ?? '—' }}</div>
      </q-card-section>

      <q-card-section>
        <div class="plot">
          <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" role="img" :aria-label="$t('battery.chart')">
            <line v-for="g in grid" :key="g" class="grid" x1="0" :x2="W" :y1="g" :y2="g" />
            <path :d="chart.d" class="line" fill="none" vector-effect="non-scaling-stroke" />
          </svg>
          <span v-if="chart.hi != null" class="scale top">{{ fmt(chart.hi) }}</span>
          <span v-if="chart.lo != null" class="scale bottom">{{ fmt(chart.lo) }}</span>
        </div>
        <div class="row justify-between text-caption text-grey q-mt-xs">
          <span>{{ points.length > 1 ? $t('battery.since', { v: duration(points[0].t) }) : '' }}</span>
          <span>{{ $t('battery.now') }}</span>
        </div>
      </q-card-section>

      <q-card-section v-if="stats" class="row q-col-gutter-md text-center q-pt-none">
        <div class="col">
          <div class="text-caption text-grey">{{ $t('battery.start') }}</div>
          <div class="text-mono">{{ fmt(stats.first) }}</div>
        </div>
        <div class="col">
          <div class="text-caption text-grey">{{ $t('battery.min') }}</div>
          <div class="text-mono">{{ fmt(stats.min) }}</div>
        </div>
        <div class="col">
          <div class="text-caption text-grey">{{ $t('battery.drop') }}</div>
          <div class="text-mono">{{ fmt(stats.drop) }}</div>
        </div>
      </q-card-section>

      <q-card-section class="text-caption text-grey q-pt-none">
        {{ points.length < 2 ? $t('battery.wait') : $t(volts ? 'battery.hintVolts' : 'battery.hintPct') }}
      </q-card-section>

      <q-card-actions align="right">
        <q-btn v-close-popup flat :label="$t('common.close')" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { tr } from '@/i18n/index.js';
import { useConnectionStore } from '@/stores/connection.js';
import { useFleetStore } from '@/stores/fleet.js';
import { seriesPath } from '@/lib/chart.js';

const model = defineModel({ type: Boolean });
const props = defineProps({ robot: { type: Number, default: 1 } });
const { t } = useI18n();
const fleet = useFleetStore();
// the robot whose battery is shown (several robots: each has its own tag in the header)
const conn = computed(() => useConnectionStore(props.robot));
const W = 600;
const H = 140;
const grid = [H / 4, H / 2, (H * 3) / 4];

const volts = computed(() => conn.value.can('battery'));
const points = computed(() => conn.value.batteryLog);
const chart = computed(() => {
  const p = points.value;
  if (!p.length) return { d: '', lo: null, hi: null };
  // at least 0.5 V (or 10 %) high: a flat battery reads as a flat line, not as noise blown up
  const vals = p.map((x) => x.v);
  const span = volts.value ? 500 : 10;
  const mid = (Math.min(...vals) + Math.max(...vals)) / 2;
  const lo = Math.min(Math.min(...vals), mid - span / 2);
  const hi = Math.max(Math.max(...vals), mid + span / 2);
  return seriesPath(p, p[0].t, Math.max(p[p.length - 1].t, p[0].t + 1000), W, H, { lo, hi });
});
const stats = computed(() => {
  const p = points.value;
  if (p.length < 2) return null;
  const vals = p.map((x) => x.v);
  const first = vals[0];
  const min = Math.min(...vals);
  return { first, min, drop: first - vals[vals.length - 1] };
});

/** mV → "7.85 V", % → "80 %" */
const fmt = (v) => (v == null ? '—' : volts.value ? t('common.volts', { v: (v / 1000).toFixed(2) }) : `${Math.round(v)} %`);
function duration(ms) {
  const s = Math.round((points.value[points.value.length - 1].t - ms) / 1000);
  return s < 120 ? t('battery.sec', { v: s }) : t('battery.min_', { v: Math.round(s / 60) });
}

let unwatch = null;
function onShow() {
  unwatch = conn.value.watchBattery();
}
function onHide() {
  unwatch?.();
  unwatch = null;
}
// another robot's tag while open: read that one often instead
watch(conn, (c) => {
  if (!unwatch) return;
  unwatch();
  unwatch = c.watchBattery();
});
</script>

<style scoped>
.battery-card {
  width: min(560px, 94vw);
  max-width: none;
}
.now {
  font-size: 1.6rem;
}
.plot {
  position: relative;
  height: 140px;
  border: 1px solid var(--line);
}
.plot svg {
  width: 100%;
  height: 100%;
  display: block;
}
.grid {
  stroke: var(--line);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
}
.line {
  stroke: var(--q-primary);
  stroke-width: 2;
}
.scale {
  position: absolute;
  left: 4px;
  font-family: var(--font-mono);
  font-size: 11px;
  opacity: 0.7;
}
.scale.top {
  top: 2px;
}
.scale.bottom {
  bottom: 2px;
}
</style>
