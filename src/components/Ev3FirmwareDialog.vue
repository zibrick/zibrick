<template>
  <!-- EV3 firmware update over USB (lib/ev3fw.js): pick the official file, update mode, write -->
  <q-dialog v-model="model" :persistent="busy" @hide="reset">
    <q-card class="fw-card">
      <q-card-section class="row items-center no-wrap q-pb-none">
        <q-icon name="system_update_alt" size="md" color="primary" />
        <div class="text-h6 q-ml-sm">{{ $t('firmware.title') }} · EV3</div>
        <q-space />
        <q-btn v-if="!busy" v-close-popup flat round dense icon="close" :aria-label="$t('common.close')" />
      </q-card-section>

      <q-card-section v-if="!supported">
        <q-banner rounded dense class="bg-orange-1 text-dark">{{ $t('ev3fw.noBrowser') }}</q-banner>
      </q-card-section>

      <template v-else-if="stage === 'done'">
        <q-card-section class="text-center">
          <q-icon name="check_circle" color="positive" size="64px" />
          <div class="text-subtitle1 q-mt-sm">{{ $t('ev3fw.done') }}</div>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn v-close-popup color="primary" :label="$t('common.close')" />
        </q-card-actions>
      </template>

      <template v-else>
        <q-card-section class="q-gutter-sm">
          <div class="text-subtitle2">1. {{ $t('firmware.pickFile') }}</div>
          <q-file v-model="file" dense outlined accept=".bin" :disable="busy" :label="$t('firmware.pickFile')" :error="fileError" :error-message="$t('ev3fw.badFile')" />
          <div class="text-caption text-grey">{{ $t('ev3fw.fileHint') }}</div>
          <q-banner rounded dense class="bg-orange-1 text-dark">
            <template #avatar><q-icon name="warning" color="orange-9" /></template>
            {{ $t('firmware.erases') }}
            <template v-if="conn.connected && conn.can('files')" #action>
              <q-btn flat dense no-caps color="orange-10" icon="archive" :label="$t('files.backup')" :loading="files.busy" :disable="busy" @click="files.backup()" />
            </template>
          </q-banner>
        </q-card-section>

        <q-card-section class="q-gutter-sm">
          <div class="text-subtitle2">2. {{ $t('firmware.mode') }}</div>
          <template v-if="conn.connected && conn.can('ev3Firmware')">
            <div>{{ $t('ev3fw.modeApp') }}</div>
            <q-btn outline color="primary" icon="restart_alt" :label="$t('firmware.toMode')" :disable="busy" @click="toUpdateMode" />
          </template>
          <div>{{ $t('ev3fw.modeButtons') }}</div>
          <div v-if="isLinux" class="text-caption text-grey">
            {{ $t('ev3fw.linux') }}
            <pre class="fw-cmd">{{ LINUX }}</pre>
          </div>
        </q-card-section>

        <q-card-section class="q-gutter-sm">
          <div class="text-subtitle2">3. {{ $t('firmware.write') }}</div>
          <div>{{ $t('ev3fw.writeHint') }}</div>
          <q-btn color="primary" icon="memory" :label="$t('firmware.start')" :loading="busy" :disable="!image" @click="write" />
          <div v-if="version" class="text-caption text-grey">{{ $t('ev3fw.version', version) }}</div>
          <template v-if="busy || progress">
            <q-linear-progress :value="progress" :indeterminate="stage === 'erase' || stage === 'verify'" color="primary" size="10px" class="q-mt-sm" />
            <div class="text-caption">{{ stageText }}</div>
          </template>
          <q-banner v-if="error" rounded dense class="bg-red-1 text-dark">
            <template #avatar><q-icon name="error" color="negative" /></template>
            {{ $t('ev3fw.failed', { e: error }) }}
          </q-banner>
        </q-card-section>
      </template>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { t } from '@/i18n/index.js';
import { useConnectionStore } from '@/stores/connection.js';
import { useLogStore } from '@/stores/log.js';
import { useFilesStore } from '@/stores/files.js';
import { Ev3Bootloader, isEv3Image } from '@/lib/ev3fw.js';

const model = defineModel({ type: Boolean, default: false });
const conn = useConnectionStore();
const log = useLogStore();
const files = useFilesStore();

const supported = Ev3Bootloader.isSupported() && !/Android/i.test(navigator.userAgent ?? '');
const isLinux = /Linux/i.test(navigator.userAgent ?? '') && !/Android/i.test(navigator.userAgent ?? '');
const LINUX = `echo 'KERNEL=="hidraw*", ATTRS{idVendor}=="0694", ATTRS{idProduct}=="0006", MODE="0666"' | \\
  sudo tee /etc/udev/rules.d/70-lego-0006.rules
sudo udevadm control --reload-rules`;

const file = ref(null);
const image = ref(null);
const fileError = ref(false);
const busy = ref(false);
const stage = ref('');
const done = ref(0);
const total = ref(1);
const error = ref('');
const version = ref(null);

const progress = computed(() => {
  // erase 10 %, write 80 %, verify 10 %
  const f = total.value ? done.value / total.value : 0;
  return { erase: 0.1, write: 0.1 + 0.8 * f, verify: 0.95, start: 1 }[stage.value] ?? 0;
});
const stageText = computed(() => {
  if (!stage.value) return t('firmware.stage.connect');
  if (stage.value === 'erase') return t('ev3fw.stage.erase');
  if (stage.value === 'write') return `${t('firmware.stage.write')} ${Math.floor(progress.value * 100)} %`;
  return t('firmware.stage.' + stage.value);
});

watch(file, async (f) => {
  image.value = null;
  fileError.value = false;
  if (!f) return;
  const bytes = new Uint8Array(await f.arrayBuffer());
  if (isEv3Image(bytes)) image.value = bytes;
  else fileError.value = true;
});

function reset() {
  if (busy.value) return;
  stage.value = '';
  error.value = '';
  done.value = 0;
  version.value = null;
}

async function toUpdateMode() {
  const n = conn.nxt;
  if (!n?.enterFirmwareUpdate) return;
  await n.enterFirmwareUpdate().catch(() => {});
  await conn.disconnect();
  log.info(t('ev3fw.modeSent'));
}

async function write() {
  error.value = '';
  stage.value = '';
  done.value = 0;
  let bl = null;
  busy.value = true;
  try {
    bl = await Ev3Bootloader.request();
    if (conn.connected) await conn.disconnect();
    await bl.open();
    const v = await bl.version().catch(() => null);
    if (v) version.value = { hw: v.hardware.toFixed(2), ee: v.eeprom.toFixed(2) };
    await bl.flash(image.value, (p) => {
      stage.value = p.stage;
      done.value = p.done;
      total.value = p.total;
    });
    stage.value = 'done';
    log.info(t('ev3fw.logDone'));
  } catch (e) {
    if (e?.name !== 'NotFoundError') {
      error.value = e?.message ?? String(e);
      log.error(t('ev3fw.failed', { e: error.value }));
    }
    if (stage.value !== 'done') stage.value = '';
  } finally {
    await bl?.close();
    busy.value = false;
  }
}
</script>

<style scoped>
.fw-cmd {
  white-space: pre-wrap;
  word-break: break-all;
  font-size: 11px;
  margin: 4px 0;
}
.fw-card {
  width: 560px;
  max-width: 96vw;
}
</style>
