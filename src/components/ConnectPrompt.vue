<template>
  <!-- a tab that needs the robot, while nothing is connected: one big way to connect,
       and the simulator for trying without one -->
  <div class="connect-prompt column items-center text-center q-pa-lg">
    <q-icon name="link_off" size="64px" class="text-grey" />
    <div class="text-h6 q-mt-sm">{{ $t('empty.title') }}</div>
    <div class="text-grey q-mb-md">{{ $t('empty.text') }}</div>
    <div class="column q-gutter-sm items-stretch" style="min-width: 240px">
      <q-btn v-if="realKind" color="primary" unelevated size="lg" :icon="realKind === 'usb' ? 'usb' : 'bluetooth'" :label="$t('connect.connect')" :loading="conn.status === 'connecting'" @click="connect(realKind)" />
      <q-btn v-if="!kid.on && conn.models.length > 1" flat no-caps icon="apps" :label="$t('wizard.pick')" @click="wizard.show(1)" />
      <q-btn v-if="hasSim" outline size="lg" icon="smart_toy" :label="$t('empty.trySim')" :disable="conn.status === 'connecting'" @click="connect('sim')" />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useQuasar } from 'quasar';
import { useConnectionStore } from '@/stores/connection.js';
import { useConnectWizard } from '@/stores/connectWizard.js';
import { useKidStore } from '@/stores/kid.js';

const $q = useQuasar();
const conn = useConnectionStore();
const wizard = useConnectWizard();
const kid = useKidStore();
const kinds = computed(() => Object.keys(conn.brick.transports));
// the first real way of connecting this browser supports (as the Connect button in the header)
const realKind = computed(() => kinds.value.find((k) => k !== 'sim' && conn.support[k]) ?? null);
const hasSim = computed(() => kinds.value.includes('sim'));

async function connect(kind) {
  try {
    await conn.connect(kind);
  } catch (e) {
    if (e.name !== 'NotFoundError') $q.notify({ type: 'negative', message: e.message, timeout: 6000 });
  }
}
</script>

<style scoped>
.connect-prompt {
  border: 1px dashed var(--line-strong);
  clip-path: var(--chamfer);
}
</style>
