<template>
  <!-- the sensors over time: one lane per port, each on its own scale, a shared time axis -->
  <q-card flat bordered class="q-mt-md">
    <q-card-section class="row items-center q-gutter-sm">
      <div class="text-h6">{{ $t('sensors.chart') }}</div>
      <q-space />
      <q-btn-toggle v-model="windowSec" dense no-caps unelevated toggle-color="primary" :options="[10, 30, 60, 120].map((v) => ({ value: v, label: $t('common.seconds', { v }) }))" />
      <q-btn dense outline no-caps :icon="frozen ? 'play_arrow' : 'pause'" :label="frozen ? $t('sensors.resume') : $t('sensors.pause')" @click="toggleFreeze" />
      <q-btn dense outline no-caps icon="download" label="CSV" :disable="!rows.length" @click="exportCsv" />
    </q-card-section>
    <q-card-section v-if="!lanes.length" class="text-grey">{{ $t('sensors.chartEmpty') }}</q-card-section>
    <q-card-section v-else class="q-pt-none">
      <div v-for="l in lanes" :key="l.port" class="lane">
        <div class="lane-head row items-baseline no-wrap">
          <span class="name ellipsis">{{ l.name }}</span>
          <q-space />
          <span class="now">{{ l.now ?? '—' }}</span>
        </div>
        <div class="plot">
          <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none">
            <line v-for="tk in ticks" :key="tk" :x1="x(tk)" :x2="x(tk)" y1="0" :y2="H" class="grid" />
            <path :d="l.d" fill="none" vector-effect="non-scaling-stroke" class="line" />
          </svg>
          <span class="scale top">{{ fmt(l.hi) }}</span>
          <span class="scale bottom">{{ fmt(l.lo) }}</span>
        </div>
      </div>
      <div class="axis">
        <span v-for="tk in ticks" :key="tk" :style="{ left: (x(tk) / W) * 100 + '%', transform: x(tk) < 1 ? 'none' : undefined }">{{ tk ? $t('common.seconds', { v: tk }) : '0' }}</span>
      </div>
    </q-card-section>
  </q-card>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { tr } from '@/i18n/index.js';
import { portName } from '@/lib/bricks/index.js';
import { seriesPath, timeTicks, timelineCsv } from '@/lib/chart.js';
import { useSensorsStore } from '@/stores/sensors.js';
import { useConnectionStore } from '@/stores/connection.js';
import { saveBlob } from '@/stores/files.js';

const sensors = useSensorsStore();
const conn = useConnectionStore();
const W = 600;
const H = 80;
const windowSec = ref(30);
const frozen = ref(null); // a copy of the timeline while paused
const now = ref(performance.now());
let timer = null;
onMounted(() => (timer = setInterval(() => !frozen.value && (now.value = performance.now()), 200)));
onBeforeUnmount(() => clearInterval(timer));

const rows = computed(() => frozen.value?.rows ?? sensors.timeline);
const tEnd = computed(() => frozen.value?.t ?? now.value);
const t0 = computed(() => tEnd.value - windowSec.value * 1000);
const x = (sec) => W + (sec / windowSec.value) * W;
const ticks = computed(() => timeTicks(windowSec.value));
const fmt = (v) => (v == null ? '' : Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10);

const lanes = computed(() =>
  sensors.settings.ports
    .map((id, port) => ({ id, port }))
    .filter((p) => p.id !== 'none')
    .map(({ id, port }) => {
      const pts = rows.value.map((r) => ({ t: r.t, v: r.v[port] }));
      const s = seriesPath(pts, t0.value, tEnd.value, W, H);
      return { port, name: `${portName(conn.brick, port)} · ${tr(sensors.label(id))}`, now: sensors.values[port]?.display, ...s };
    }),
);

function toggleFreeze() {
  frozen.value = frozen.value ? null : { rows: sensors.timeline.map((r) => ({ t: r.t, v: [...r.v] })), t: now.value };
}
function exportCsv() {
  const heads = sensors.settings.ports.map((id, p) => `port${portName(conn.brick, p)}_${id}`);
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  saveBlob(`zibrick-sensors-${stamp}.csv`, timelineCsv(rows.value, heads), 'text/csv');
}
</script>

<style scoped>
.lane {
  margin-bottom: 10px;
}
.lane-head {
  font-size: 13px;
}
.name {
  color: var(--muted);
}
.now {
  font-family: var(--font-mono);
}
.plot {
  position: relative;
  height: 80px;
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
  color: var(--muted);
}
.scale.top {
  top: 2px;
}
.scale.bottom {
  bottom: 2px;
}
.axis {
  position: relative;
  height: 16px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--muted);
}
.axis span {
  position: absolute;
  transform: translateX(-100%);
  white-space: nowrap;
}
</style>
