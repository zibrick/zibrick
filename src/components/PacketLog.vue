<template>
  <!-- raw packets to/from the brick: for models whose protocol is still being checked -->
  <q-card flat bordered>
    <q-card-section class="row items-center q-pb-none">
      <div class="text-subtitle1">{{ $t('brick.packets') }}</div>
      <q-space />
      <q-toggle v-model="hideDrive" dense size="sm" :label="$t('brick.hideDrive')" class="q-mr-sm" />
      <q-btn :aria-label="$t('brick.copyPackets')" flat dense icon="content_copy" :disable="!rows.length" @click="copy">
        <q-tooltip>{{ $t('brick.copyPackets') }}</q-tooltip>
      </q-btn>
    </q-card-section>
    <q-card-section class="text-caption text-grey q-pt-xs">{{ $t('brick.packetsHint') }}</q-card-section>
    <div class="packets">
      <div v-for="(p, i) in shown" :key="i" :class="p.dir === 'rx' ? 'text-positive' : ''">
        {{ time(p.at) }} {{ p.dir === 'rx' ? '←' : '→' }} {{ p.hex }}
      </div>
      <div v-if="!shown.length" class="text-grey">—</div>
    </div>
  </q-card>
</template>

<script setup>
import { ref, computed } from 'vue';
import { useQuasar, copyToClipboard } from 'quasar';
import { useConnectionStore } from '@/stores/connection.js';
import { useWhileMounted } from '@/composables/useWhileMounted.js';
import { t } from '@/i18n/index.js';

const $q = useQuasar();
const conn = useConnectionStore();
const rows = ref([]);
// drive refreshes go out several times a second and bury everything else
const hideDrive = ref(true);
const isDrive = (p) => p.dir === 'tx' && p.hex.startsWith('55 02 02 00');
const shown = computed(() => (hideDrive.value ? rows.value.filter((p) => !isDrive(p)) : rows.value).slice(-80).reverse());
const time = (at) => new Date(at).toLocaleTimeString(undefined, { hour12: false }) + '.' + String(at % 1000).padStart(3, '0');

useWhileMounted(() => {
  const id = setInterval(() => (rows.value = conn.nxt?.traffic ? [...conn.nxt.traffic] : rows.value), 500);
  return () => clearInterval(id);
});

function copy() {
  const text = rows.value.map((p) => `${time(p.at)} ${p.dir} ${p.hex}`).join('\n');
  copyToClipboard(text).then(() => $q.notify({ message: t('brick.copied'), timeout: 1200 }));
}
</script>

<style scoped>
.packets {
  max-height: 320px;
  overflow-y: auto;
  font-family: monospace;
  font-size: 12px;
  padding: 0 16px 12px;
  white-space: nowrap;
}
</style>
