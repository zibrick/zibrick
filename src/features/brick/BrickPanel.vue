<template>
  <div class="row q-col-gutter-md">
    <div v-if="!conn.connected" class="col-12"><ConnectPrompt /></div>
    <div class="col-12 col-md-5 q-gutter-md">
      <q-card flat bordered>
        <q-card-section>
          <div class="row items-center">
            <div class="text-subtitle1">{{ $t('brick.title') }}</div>
            <q-space />
            <q-btn :aria-label="$t('common.refresh')" flat dense icon="refresh" :disable="!conn.connected" @click="conn.refreshInfo()" />
          </div>
          <q-markup-table flat dense separator="none" class="q-mt-sm">
            <tbody>
              <tr><td class="text-grey">{{ $t('brick.name') }}</td><td>{{ conn.device?.name ?? '—' }}</td></tr>
              <tr><td class="text-grey">{{ $t('brick.model') }}</td><td>{{ tr(conn.brick.title) }}</td></tr>
              <!-- details appear once the brick reports them -->
              <tr v-if="conn.device?.btAddress"><td class="text-grey">Bluetooth</td><td>{{ conn.device?.btAddress ?? '—' }}</td></tr>
              <tr v-if="conn.firmware?.firmware"><td class="text-grey">{{ $t('brick.firmware') }}</td><td>{{ conn.firmware?.firmware ?? '—' }}</td></tr>
              <tr v-if="conn.firmware?.protocol"><td class="text-grey">{{ $t('brick.protocol') }}</td><td>{{ conn.firmware?.protocol ?? '—' }}</td></tr>
              <tr v-if="conn.can('battery|batteryPct')"><td class="text-grey">{{ $t('brick.battery') }}</td><td>{{ conn.battery?.text ?? '—' }}</td></tr>
              <tr v-if="conn.device?.freeFlash != null"><td class="text-grey">{{ $t('brick.free') }}</td><td>{{ conn.device?.freeFlash != null ? $t('common.kb', { v: (conn.device.freeFlash / 1024).toFixed(1) }) : '—' }}</td></tr>
              <tr><td class="text-grey">{{ $t('brick.channel') }}</td><td>{{ conn.transportLabel || '—' }}</td></tr>
            </tbody>
          </q-markup-table>
        </q-card-section>
        <q-card-section v-if="conn.can('rename') && !kid.on" class="row q-gutter-sm items-center">
          <q-input v-model="newName" dense outlined :label="$t('brick.newName')" :maxlength="2 * (conn.brick.nameMax ?? 15)" :hint="finalName && finalName !== newName.trim() ? $t('brick.nameAs', { name: finalName }) : $t('brick.nameLimit', { n: conn.brick.nameMax ?? 15 })" class="col" />
          <q-btn color="primary" :label="$t('brick.rename')" :disable="!conn.connected || !finalName" @click="rename" />
        </q-card-section>
      </q-card>

      <!-- firmware update: shown for the NXT also when nothing is connected (a ticking brick cannot connect) -->
      <q-card v-if="conn.can('firmware') && !conn.isSim && !kid.on" flat bordered>
        <q-card-section class="row items-center no-wrap q-gutter-sm">
          <q-icon name="system_update_alt" size="sm" color="primary" />
          <div class="col">
            <div class="text-subtitle1">{{ $t('firmware.title') }}</div>
            <div class="text-caption text-grey">{{ $t('firmware.cardHint') }}</div>
          </div>
          <q-btn outline color="primary" :label="$t('firmware.open')" @click="fwOpen = true" />
        </q-card-section>
      </q-card>
      <FirmwareDialog v-model="fwOpen" />
      <q-card v-if="conn.can('ev3Firmware') && !conn.isSim && !kid.on" flat bordered>
        <q-card-section class="row items-center no-wrap q-gutter-sm">
          <q-icon name="system_update_alt" size="sm" color="primary" />
          <div class="col">
            <div class="text-subtitle1">{{ $t('firmware.title') }}</div>
            <div class="text-caption text-grey">{{ $t('ev3fw.cardHint') }}</div>
          </div>
          <q-btn outline color="primary" :label="$t('firmware.open')" @click="ev3FwOpen = true" />
        </q-card-section>
      </q-card>
      <Ev3FirmwareDialog v-model="ev3FwOpen" />
      <RcxToolsCard v-if="conn.can('rcxTools') && !kid.on && !conn.nxt?.needsFirmware" />
      <RcxFirmwareCard v-if="conn.can('rcxFirmware') && !conn.isSim && !kid.on" />

      <!-- micro:bit cars: the program for the micro:bit, also before connecting (without it the car can't connect) -->
      <q-card v-if="conn.can('microbitHex') && !kid.on" flat bordered>
        <q-card-section class="row items-center no-wrap q-gutter-sm">
          <q-icon name="memory" size="sm" color="primary" />
          <div class="col">
            <div class="text-subtitle1">{{ $t('microbitCar.title') }}</div>
            <div class="text-caption text-grey">{{ $t('microbitCar.hint') }}</div>
          </div>
          <q-btn outline color="primary" icon="download" :label="$t('microbitCar.download')" :href="CAR_HEX" download="zibrick-car.hex" />
        </q-card-section>
      </q-card>

      <q-card v-if="conn.can('lejos') && !kid.on" flat bordered>
        <q-card-section>
          <div class="text-subtitle1">leJOS MINDdroid</div>
          <q-toggle v-model="lejos.settings.speak" :label="$t('brick.speak')" />
          <q-toggle v-model="lejos.settings.vibrate" :label="$t('brick.vibrate')" />
        </q-card-section>
      </q-card>

      <q-banner v-if="conn.brick.beta && !betaClosed[conn.settings.model]" rounded dense class="bg-orange-1 text-dark">
        <template #avatar><q-icon name="science" color="orange-9" /></template>
        {{ $t('brick.betaNote', { model: tr(conn.brick.title) }) }}
        <template #action>
          <q-btn flat dense no-caps color="orange-10" icon="bug_report" :label="$t('app.report')" :href="ISSUES_URL" target="_blank" />
          <q-btn flat round dense color="orange-10" icon="close" :aria-label="$t('common.close')" @click="betaClosed[conn.settings.model] = true" />
        </template>
      </q-banner>

      <PacketLog v-if="conn.can('packetLog') && !kid.on" />
    </div>

    <!-- kids mode: only what the brick is and its battery -->
    <div v-if="!kid.on" class="col-12 col-md-7">
      <q-card flat bordered>
        <q-card-section class="row items-center">
          <div class="text-subtitle1">{{ $t('brick.log') }}</div>
          <q-space />
          <q-btn :aria-label="$t('brick.clearLog')" flat dense icon="delete_sweep" @click="log.clear()" />
        </q-card-section>
        <q-list dense separator class="log">
          <q-item v-for="(e, i) in log.entries" :key="i">
            <q-item-section avatar style="min-width: 24px">
              <q-icon :name="icons[e.level]" :color="colors[e.level]" size="xs" />
            </q-item-section>
            <q-item-section>
              <q-item-label>{{ e.text }}</q-item-label>
            </q-item-section>
            <q-item-section side class="text-caption">{{ e.t.toLocaleTimeString() }}</q-item-section>
          </q-item>
        </q-list>
      </q-card>
    </div>
  </div>
</template>

<script setup>
import ConnectPrompt from '@/components/ConnectPrompt.vue';
import { CAR_HEX } from '../../lib/microbitcar.js';
import { useKidStore } from '@/stores/kid.js';
import { ref, computed } from 'vue';
import { t, tr } from '@/i18n/index.js';
import { useConnectionStore } from '../../stores/connection.js';
import { useLogStore } from '../../stores/log.js';
import { useLejosStore } from '../../stores/lejos.js';
import PacketLog from '../../components/PacketLog.vue';
import Ev3FirmwareDialog from '@/components/Ev3FirmwareDialog.vue';
import FirmwareDialog from '../../components/FirmwareDialog.vue';
import RcxFirmwareCard from '../../components/RcxFirmwareCard.vue';
import RcxToolsCard from '../../components/RcxToolsCard.vue';
import { ISSUES_URL } from '../../lib/project.js';
import { brickName } from '../../lib/names.js';
import { persistedReactive } from '../../composables/persisted.js';
const kid = useKidStore();

// the "beta" note, closed per model
const betaClosed = persistedReactive('betaClosed', {});

const conn = useConnectionStore();
const log = useLogStore();
const lejos = useLejosStore();
const newName = ref('');
const fwOpen = ref(false);
const ev3FwOpen = ref(false);
const icons = { info: 'info', warn: 'warning', error: 'error' };
const colors = { info: 'primary', warn: 'warning', error: 'negative' };

// what the brick will really store: Latin letters, cut to its length (lib/names.js)
const finalName = computed(() => brickName(newName.value, conn.brick.nameMax ?? 15));

async function rename() {
  const name = finalName.value;
  await conn.run(async (n) => {
    await n.setBrickName(name);
    log.info(t('brick.renamed', { name }));
  });
  newName.value = '';
  await conn.refreshInfo();
}
</script>

<style scoped>
.log {
  max-height: 520px;
  overflow-y: auto;
  font-family: monospace;
  font-size: 12px;
}
</style>
