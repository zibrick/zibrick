<template>
  <!-- RCX: a brick with new batteries has no firmware and only takes a firmware download through the tower -->
  <q-card flat bordered>
    <q-card-section class="row items-center no-wrap q-gutter-sm">
      <q-icon name="system_update_alt" size="sm" :color="missing ? 'warning' : 'primary'" />
      <div class="col">
        <div class="text-subtitle1">{{ $t('rcxFw.title') }}</div>
        <div class="text-caption" :class="missing ? 'text-warning' : 'text-grey'">{{ missing ? $t('rcxFw.missing') : $t('rcxFw.hint') }}</div>
      </div>
      <q-btn outline color="primary" :disable="!conn.connected || busy" :loading="busy" :label="$t('rcxFw.pick')" @click="file.click()" />
      <input ref="file" type="file" accept=".lgo,.srec,.s19" hidden @change="pick" />
    </q-card-section>
    <q-card-section v-if="busy || done" class="q-pt-none">
      <q-linear-progress :value="progress" color="primary" size="10px" rounded />
      <div class="text-caption text-grey q-mt-xs">{{ done ? $t('rcxFw.done') : $t('rcxFw.sending', { p: Math.round(progress * 100) }) }}</div>
    </q-card-section>
  </q-card>
</template>

<script setup>
import { ref, computed } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { useConnectionStore } from '@/stores/connection.js';
import { useLogStore } from '@/stores/log.js';

const $q = useQuasar();
const { t } = useI18n();
const conn = useConnectionStore();
const log = useLogStore();
const file = ref(null);
const busy = ref(false);
const done = ref(false);
const progress = ref(0);
const missing = computed(() => conn.connected && conn.firmware?.protocol && !!conn.nxt?.needsFirmware);

async function pick(e) {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (!f) return;
  if (f.size > 200000) return $q.notify({ type: 'negative', message: t('rcxFw.bad') });
  const text = await f.text();
  busy.value = true;
  done.value = false;
  progress.value = 0;
  try {
    await conn.run((n) => n.uploadFirmware(text, (a, b) => (progress.value = a / b)), { rethrow: true });
    done.value = true;
    log.info(t('rcxFw.done'));
    await conn.refreshInfo();
  } catch (err) {
    $q.notify({ type: 'negative', message: t('rcxFw.failed', { msg: err.message }) });
  } finally {
    busy.value = false;
  }
}
</script>
