<template>
  <div>
    <!-- the LEGO set: configures ports and hides sensors the set doesn't have -->
    <div class="row items-center q-gutter-sm q-mb-md">
      <q-select
        :model-value="kit.settings.id"
        :options="kitOptions"
        emit-value
        map-options
        dense
        outlined
        :label="$t('kits.myKit')"
        style="min-width: 260px"
        @update:model-value="(v) => kit.apply(v)"
      />
      <q-btn v-if="kit.kit.sensors" flat dense icon="settings_backup_restore" :label="$t('kits.reset')" @click="kit.apply()" />
      <q-btn outline dense no-caps icon="cable" :label="$t('wiring.open')" @click="wizard.show()" />
      <q-btn v-if="conn.can('sensorDetect')" outline dense no-caps icon="search" :label="$t('sensors.detect')" :disable="!conn.connected" @click="detectNow" />
      <div v-if="kit.kit.sensors" class="text-caption text-grey">{{ kitPorts }}</div>
    </div>

    <div class="row q-col-gutter-md">
      <div v-for="p in sensors.settings.ports.length" :key="p" class="col-12 col-sm-6 col-lg-3">
        <q-card flat bordered>
          <q-card-section>
            <div class="text-h6">{{ $t('sensors.port', { p: portName(conn.brick, p - 1) }) }}</div>
            <q-select
              :model-value="sensors.settings.ports[p - 1]"
              :options="options"
              emit-value
              map-options
              dense
              outlined
              :label="$t('sensors.sensor')"
              @update:model-value="(v) => setSensor(p - 1, v)"
            />
          </q-card-section>
          <q-card-section class="value-box">
            <template v-if="sensors.settings.ports[p - 1] === 'none'">
              <div class="text-grey">{{ $t('sensors.notSet') }}</div>
            </template>
            <template v-else-if="sensors.values[p - 1]">
              <div class="row items-center q-gutter-sm">
                <div v-if="sensors.values[p - 1].color" class="swatch" :style="{ background: sensors.values[p - 1].color }" />
                <div class="text-h5">{{ sensors.values[p - 1].display }}</div>
              </div>
              <Sparkline :values="sensors.history[p - 1]" />
              <!-- light sensor: calibrate on the line and on the floor for line following -->
              <div v-if="sensors.settings.ports[p - 1] === 'lightActive'" class="q-mt-sm">
                <div class="text-caption text-grey">{{ $t('kits.calibrateHint') }}</div>
                <div class="row items-center q-gutter-xs q-mt-xs">
                  <q-btn dense outline no-caps icon="contrast" :label="$t('kits.black', { v: kit.settings.light.black ?? '—' })" @click="calibrate(p - 1, 'black')" />
                  <q-btn dense outline no-caps icon="light_mode" :label="$t('kits.white', { v: kit.settings.light.white ?? '—' })" @click="calibrate(p - 1, 'white')" />
                  <span class="text-caption">{{ $t('kits.threshold', { v: kit.lightThreshold }) }}</span>
                </div>
              </div>
            </template>
            <template v-else>
              <div class="text-grey">{{ conn.connected ? $t('sensors.reading') : $t('common.notConnected') }}</div>
            </template>
          </q-card-section>
        </q-card>
      </div>
    </div>

    <div class="row items-center q-gutter-md q-mt-md">
      <div>{{ $t('sensors.pollPeriod', { v: sensors.settings.pollMs }) }}</div>
      <q-slider v-model="sensors.settings.pollMs" :min="50" :max="2000" :step="50" style="max-width: 300px" />
      <q-btn flat icon="download" label="CSV" :disable="!recorded.length" @click="exportCsv" />
      <q-toggle v-model="recording" :label="$t('sensors.record')" />
      <span v-if="recorded.length" class="text-caption">{{ $t('sensors.rows', recorded.length) }}</span>
    </div>
    <div v-if="conn.can('i2cDetect')" class="text-caption text-grey">
      {{ $t('sensors.hint') }}
    </div>
  </div>
</template>

<script setup>
import { ref, watch, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useQuasar } from 'quasar';
import { tr } from '@/i18n/index.js';
import { portName } from '@/lib/bricks/index.js';
import { useSensorsStore } from '../../stores/sensors.js';
import { useKitStore } from '../../stores/kit.js';
import { KITS, kitsFor } from '../../lib/kits.js';
import { useWiringWizard } from '@/composables/useWiringWizard.js';
import { useConnectionStore } from '../../stores/connection.js';
import { saveBlob } from '../../stores/files.js';
import { useWhileMounted } from '../../composables/useWhileMounted.js';
import Sparkline from '../../components/common/Sparkline.vue';

const sensors = useSensorsStore();
const conn = useConnectionStore();
const { locale, t } = useI18n();
const $q = useQuasar();
const kit = useKitStore();
const wizard = useWiringWizard();
const COLOR_DRIVERS = ['colorFull', 'colorRed', 'colorGreen', 'colorBlue', 'colorAmbient'];
const options = computed(() =>
  (locale.value,
  conn.brick.sensors
    .filter((id) => sensors.allowed(id) && (kit.kit.color || !COLOR_DRIVERS.includes(id)))
    .map((value) => ({ value, label: tr(sensors.label(value)) }))),
);
const kitOptions = computed(() => (locale.value, kitsFor(conn.brick.id).map((value) => ({ value, label: tr(KITS[value].title) }))));
async function detectNow() {
  const changed = await sensors.detect();
  for (let p = 0; p < sensors.settings.ports.length; p++) if (sensors.settings.ports[p] !== 'none') await sensors.configure(p).catch(() => {});
  $q.notify({ message: changed ? t('sensors.detected', { n: changed }) : t('sensors.detectedSame'), timeout: 1500 });
}
const kitPorts = computed(() => (locale.value, kit.kit.sensors.map((s, i) => `${portName(conn.brick, i)}: ${tr(sensors.label(s))}`).join(' · ')));

function calibrate(port, which) {
  const v = sensors.values[port]?.value;
  if (v != null) kit.settings.light[which] = v;
}

function setSensor(port, key) {
  sensors.configure(port, key);
}

// CSV recording of all sensor values
const recording = ref(false);
const recorded = ref([]);
watch(
  () => sensors.values.map((v) => v?.value),
  (vals) => {
    if (recording.value) recorded.value.push([new Date().toISOString(), ...vals]);
  },
);
watch(recording, (on) => on && (recorded.value = []));

function exportCsv() {
  const head = ['time', ...sensors.settings.ports.map((id, p) => `port${portName(conn.brick, p)}_${id}`)];
  const csv = [head, ...recorded.value].map((r) => r.map((v) => v ?? '').join(',')).join('\n');
  saveBlob('nxt-sensors.csv', csv, 'text/csv');
}

useWhileMounted(() => sensors.watch());
</script>

<style scoped>
.value-box {
  min-height: 90px;
}
.swatch {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 1px solid rgba(128, 128, 128, 0.6);
}
</style>
