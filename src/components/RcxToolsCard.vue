<template>
  <!-- RCX: infrared range, switch-off time, programs kept on the brick, messages, the datalog -->
  <q-card flat bordered>
    <q-card-section class="row items-center no-wrap q-gutter-sm">
      <q-icon name="tune" size="sm" color="primary" />
      <div class="text-subtitle1 col">{{ $t('rcxTools.title') }}</div>
    </q-card-section>

    <q-card-section class="q-pt-none column q-gutter-sm">
      <q-toggle v-model="longRange" :label="$t('rcxTools.longRange')" :disable="busy" @update:model-value="setRange" />
      <q-select
        v-model="powerDown" dense outlined emit-value map-options :disable="busy"
        :options="POWER_DOWN.map((m) => ({ value: m, label: m ? $t('rcxTools.minutes', { n: m }) : $t('rcxTools.never') }))"
        :label="$t('rcxTools.powerDown')" @update:model-value="setPowerDown"
      />
    </q-card-section>

    <q-separator />
    <q-card-section>
      <div class="text-caption text-grey q-mb-xs">{{ $t('rcxTools.programs') }}</div>
      <div class="row q-gutter-xs items-center">
        <q-btn v-for="n in 5" :key="n" outline color="primary" :label="n" :disable="busy" :aria-label="$t('rcxTools.run', { n })" @click="act((r) => r.runProgram(n))" />
        <q-btn flat color="negative" icon="stop" :label="$t('rcxTools.stop')" :disable="busy" @click="act((r) => r.stopPrograms())" />
      </div>
      <div class="row q-gutter-xs items-center q-mt-sm">
        <q-input v-model.number="message" type="number" dense outlined :min="1" :max="255" style="width: 96px" :label="$t('rcxTools.message')" />
        <q-btn outline color="primary" icon="send" :label="$t('rcxTools.send')" :disable="busy || !(message >= 1 && message <= 255)" @click="act((r) => r.sendMessage(message))" />
      </div>
    </q-card-section>

    <q-separator />
    <q-card-section>
      <div class="row items-center q-gutter-sm">
        <div class="col">
          <div class="text-caption text-grey">{{ $t('rcxTools.datalog') }}</div>
          <div class="text-caption">{{ $t('rcxTools.datalogHint') }}</div>
        </div>
        <q-btn outline color="primary" icon="download" :label="$t('rcxTools.read')" :loading="reading" :disable="busy" @click="readLog" />
      </div>
      <q-linear-progress v-if="reading" :value="progress" color="primary" class="q-mt-sm" />
      <template v-if="log">
        <div v-if="!log.length" class="text-caption text-grey q-mt-sm">{{ $t('rcxTools.empty') }}</div>
        <template v-else>
          <svg v-for="s in series" :key="s.key" class="spark q-mt-sm" viewBox="0 0 300 60" preserveAspectRatio="none" role="img" :aria-label="s.label">
            <polyline :points="s.points" fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke" />
            <text x="4" y="12" class="spark-label">{{ s.label }}: {{ s.min }}…{{ s.max }}</text>
          </svg>
          <div class="row q-gutter-sm q-mt-xs">
            <q-btn flat dense color="primary" icon="table_view" :label="$t('rcxTools.csv')" @click="saveCsv" />
            <q-btn flat dense color="primary" icon="notes" :label="$t('rcxTools.text')" @click="saveText" />
          </div>
        </template>
      </template>
    </q-card-section>
  </q-card>
</template>

<script setup>
import { ref, computed } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { useConnectionStore } from '@/stores/connection.js';
import { persistedReactive } from '@/composables/persisted.js';
import { saveBlob } from '@/stores/files.js';
import { datalogText } from '@/lib/rcx.js';

const $q = useQuasar();
const { t } = useI18n();
const conn = useConnectionStore();
const POWER_DOWN = [0, 5, 10, 15, 30, 60];
const saved = persistedReactive('rcxTools', { longRange: true, powerDown: 15, message: 1 });
const longRange = ref(saved.longRange);
const powerDown = ref(saved.powerDown);
const message = ref(saved.message);
const busy = ref(false);
const reading = ref(false);
const progress = ref(0);
const log = ref(null);

async function act(fn) {
  busy.value = true;
  saved.message = message.value;
  try {
    await conn.run(fn, { rethrow: true });
  } catch (e) {
    $q.notify({ type: 'negative', message: e.message });
  } finally {
    busy.value = false;
  }
}
const setRange = (v) => act((r) => r.setRange((saved.longRange = v)));
const setPowerDown = (v) => act((r) => r.setPowerDown((saved.powerDown = v)));

async function readLog() {
  reading.value = true;
  progress.value = 0;
  try {
    log.value = await conn.run((r) => r.readDatalog((a, b) => (progress.value = a / b)), { rethrow: true });
  } catch (e) {
    $q.notify({ type: 'negative', message: e.message });
  } finally {
    reading.value = false;
  }
}

const nameOf = (e) => t(`rcxTools.kinds.${e.kind}`, { n: e.n });
const series = computed(() => {
  const by = new Map();
  for (const e of log.value ?? []) {
    const key = `${e.kind}${e.n}`;
    if (!by.has(key)) by.set(key, { key, label: nameOf(e), values: [] });
    by.get(key).values.push(e.value);
  }
  return [...by.values()].map((s) => {
    const min = Math.min(...s.values);
    const max = Math.max(...s.values);
    const span = max - min || 1;
    const step = 300 / Math.max(1, s.values.length - 1);
    const points = s.values.map((v, i) => `${(i * step).toFixed(1)},${(56 - ((v - min) / span) * 40).toFixed(1)}`).join(' ');
    return { ...s, min, max, points };
  });
});

// the same entries as lines "Sensor 1: 45", the format of nqc -datalog_full and BricxCC
function saveText() {
  const date = new Date().toISOString().slice(0, 10);
  saveBlob(`rcx-datalog-${date}.txt`, datalogText(log.value ?? []), 'text/plain');
}

function saveCsv() {
  const rows = [['#', 'source', 'value'], ...(log.value ?? []).map((e, i) => [i + 1, nameOf(e), e.value])];
  const date = new Date().toISOString().slice(0, 10);
  saveBlob(`rcx-datalog-${date}.csv`, rows.map((r) => r.join(',')).join('\n'), 'text/csv');
}
</script>

<style scoped>
.spark {
  display: block;
  width: 100%;
  height: 60px;
  color: var(--q-primary);
  border: 1px solid var(--line, rgba(255, 255, 255, 0.12));
}
.spark-label {
  font-size: 10px;
  fill: currentColor;
  opacity: 0.85;
}
</style>
