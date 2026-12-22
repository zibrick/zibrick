<template>
  <!-- NXT firmware update over USB (lib/samba.js): pick the image, put the brick in update mode, write -->
  <q-dialog v-model="model" :persistent="busy" @hide="reset">
    <q-card class="fw-card">
      <q-card-section class="row items-center no-wrap q-pb-none">
        <q-icon name="system_update_alt" size="md" color="primary" />
        <div class="text-h6 q-ml-sm">{{ $t('firmware.title') }}</div>
        <q-space />
        <q-btn v-if="!busy" v-close-popup flat round dense icon="close" :aria-label="$t('common.close')" />
      </q-card-section>

      <q-card-section v-if="!supported">
        <q-banner rounded dense class="bg-orange-1 text-dark">{{ $t('firmware.noBrowser') }}</q-banner>
      </q-card-section>

      <template v-else-if="stage === 'done'">
        <q-card-section class="text-center">
          <q-icon name="check_circle" color="positive" size="64px" />
          <div class="text-subtitle1 q-mt-sm">{{ $t('firmware.done') }}</div>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn v-close-popup color="primary" :label="$t('common.close')" />
        </q-card-actions>
      </template>

      <template v-else>
        <q-card-section class="q-gutter-sm">
          <div class="text-subtitle2">1. {{ $t('firmware.which') }}</div>
          <q-option-group v-model="source" :options="sources" :disable="busy" dense />
          <q-file v-if="source === 'file'" v-model="file" dense outlined accept=".rfw,.bin" :disable="busy" :label="$t('firmware.pickFile')" :error="fileError" :error-message="$t('firmware.badFile')" />
          <div v-if="conn.firmware?.firmware" class="text-caption text-grey">{{ $t('firmware.current', { v: conn.firmware.firmware }) }}</div>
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
          <template v-if="viaUsb">
            <div>{{ $t('firmware.modeUsb') }}</div>
            <q-btn outline color="primary" icon="restart_alt" :label="$t('firmware.toMode')" :disable="busy" @click="toUpdateMode" />
          </template>
          <div v-else>{{ $t('firmware.modeButton') }}</div>
          <div class="text-caption text-grey">{{ $t('firmware.ticking') }}</div>
        </q-card-section>

        <q-card-section class="q-gutter-sm">
          <div class="text-subtitle2">3. {{ $t('firmware.write') }}</div>
          <div>{{ $t('firmware.writeHint') }}</div>
          <div v-if="isLinux && link === 'serial'" class="text-caption text-grey">
            {{ $t('firmware.linux') }} <code>sudo usermod -aG dialout $USER</code>
          </div>
          <div v-if="isLinux && link === 'usb'" class="text-caption text-grey">
            {{ $t('firmware.linuxUsb') }}
            <pre class="fw-cmd">{{ LINUX_USB }}</pre>
            {{ $t('firmware.linuxUsbAfter') }} <code>sudo modprobe cdc_acm; sudo systemctl start ModemManager</code>
          </div>
          <div class="row items-center q-gutter-sm">
            <q-btn color="primary" icon="memory" :label="$t('firmware.start')" :loading="busy" :disable="!image && source === 'file'" @click="write" />
            <q-btn v-if="links.length > 1" flat dense no-caps size="sm" :disable="busy" :label="$t(link === 'serial' ? 'firmware.viaWebUsb' : 'firmware.viaSerial')" @click="link = link === 'serial' ? 'usb' : 'serial'" />
          </div>
          <template v-if="busy || progress">
            <q-linear-progress :value="progress" color="primary" size="10px" class="q-mt-sm" />
            <div class="text-caption">{{ stageText }}</div>
          </template>
          <q-banner v-if="error" rounded dense class="bg-red-1 text-dark">
            <template #avatar><q-icon name="error" color="negative" /></template>
            {{ $t('firmware.failed', { e: error }) }}
          </q-banner>
        </q-card-section>
      </template>

      <q-card-section class="text-caption text-grey q-pt-none">
        {{ $t('firmware.license') }}
        <a :href="FW.home" target="_blank" rel="noopener" class="text-primary">NXT Improved Firmware {{ FW.version }}</a>, Nicolas Schodet,
        <a :href="FW.license" target="_blank" rel="noopener" class="text-primary">LEGO Open Source License</a>.
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { t } from '@/i18n/index.js';
import { useConnectionStore } from '@/stores/connection.js';
import { useLogStore } from '@/stores/log.js';
import { useFilesStore } from '@/stores/files.js';
import { SambaSerial, SambaUsb, flashFirmware, isFirmwareImage } from '@/lib/samba.js';

const model = defineModel({ type: Boolean, default: false });
const conn = useConnectionStore();
const log = useLogStore();
const files = useFilesStore();

// the bundled image (public/firmware, see README there): NXT Improved Firmware by Nicolas Schodet
const FW = {
  version: '1.29.8',
  url: 'firmware/nxt-firmware-1.29.8.rfw',
  sha256: '3950ed5e8a57e10106b254e1cb1e6ae3021b8f1ca47e909b43f960dab07c4741',
  home: 'https://nxt-firmware.ni.fr.eu.org/',
  license: 'firmware/LICENSE.txt',
};

// Linux: WebUSB needs access to the device, and the serial driver and ModemManager must leave it alone
const LINUX_USB = `echo 'SUBSYSTEM=="usb", ATTRS{idVendor}=="03eb", ATTRS{idProduct}=="6124", MODE="0666"' | sudo tee /etc/udev/rules.d/70-nxt-samba.rules
sudo udevadm control --reload-rules
sudo systemctl stop ModemManager; sudo modprobe -r cdc_acm`;
const isAndroid = /Android/i.test(navigator.userAgent ?? '');
const isLinux = /Linux/i.test(navigator.userAgent ?? '') && !isAndroid;
const isWindows = /Windows/i.test(navigator.userAgent ?? '');
// WebUSB first, the way libnxt talks to the monitor: on a real NXT (2026-12-18, Linux) the monitor
// went silent once the serial driver had opened it. Windows gives the monitor its serial driver,
// which WebUSB cannot take over, so there the serial port comes first.
const usb = SambaUsb.isSupported() ? ['usb'] : [];
const serial = SambaSerial.isSupported() && !isAndroid ? ['serial'] : [];
const links = isWindows ? [...serial, ...usb] : [...usb, ...serial];
const supported = links.length > 0;
const link = ref(links[0]);

const sources = computed(() => [
  { value: 'bundled', label: t('firmware.bundled', { v: FW.version }) },
  { value: 'file', label: t('firmware.ownFile') },
]);
const source = ref('bundled');
const file = ref(null);
const image = ref(null);
const fileError = ref(false);
const busy = ref(false);
const stage = ref('');
const done = ref(0);
const total = ref(1);
const error = ref('');

const viaUsb = computed(() => conn.connected && conn.transportKind === 'usb');
const progress = computed(() => {
  // unlock 2 %, write 78 %, verify 20 %
  const f = total.value ? done.value / total.value : 0;
  return { unlock: 0.02 * f, write: 0.02 + 0.78 * f, verify: 0.8 + 0.2 * f, start: 1, done: 1 }[stage.value] ?? 0;
});
const stageText = computed(() => (stage.value ? t('firmware.stage.' + stage.value) : t('firmware.stage.connect')));

watch(file, async (f) => {
  image.value = null;
  fileError.value = false;
  if (!f) return;
  const bytes = new Uint8Array(await f.arrayBuffer());
  if (isFirmwareImage(bytes)) image.value = bytes;
  else fileError.value = true;
});
watch(source, () => { error.value = ''; });

function reset() {
  if (busy.value) return;
  stage.value = '';
  error.value = '';
  done.value = 0;
}

async function bundled() {
  const res = await fetch(FW.url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
  if (hash !== FW.sha256) throw new Error(t('firmware.corrupt'));
  return bytes;
}

async function toUpdateMode() {
  const n = conn.nxt;
  if (!n) return;
  await n.bootSamba();
  await conn.disconnect();
  log.info(t('firmware.modeSent'));
}

async function write() {
  error.value = '';
  busy.value = true;
  stage.value = '';
  done.value = 0;
  const l = link.value === 'serial' ? new SambaSerial() : new SambaUsb();
  try {
    const img = source.value === 'file' ? image.value : await bundled();
    if (conn.connected) await conn.disconnect(); // the brick is about to restart anyway
    await l.open();
    await flashFirmware(l, img, (p) => {
      stage.value = p.stage;
      done.value = p.done;
      total.value = p.total;
    });
    stage.value = 'done';
    log.info(t('firmware.logDone'));
  } catch (e) {
    // the picker closed without a choice: not an error
    if (e?.name !== 'NotFoundError') {
      error.value = e?.message ?? String(e);
      log.error(t('firmware.failed', { e: error.value }));
    }
    if (stage.value !== 'done') stage.value = '';
  } finally {
    await l.close();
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
