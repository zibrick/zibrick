<template>
  <!-- "Check the connection": browser, Bluetooth, permissions, the brick's answers (lib/diagnose.js) -->
  <q-dialog v-model="model" @show="run">
    <q-card style="width: 520px; max-width: 100vw">
      <q-card-section class="row items-center q-gutter-sm">
        <q-icon name="network_check" size="sm" color="primary" />
        <div class="text-h6 col">{{ $t('diag.title') }}</div>
        <q-btn flat round dense icon="close" :aria-label="$t('help.ok')" @click="model = false" />
      </q-card-section>
      <q-card-section class="q-pt-none">
        <div class="text-caption text-grey q-mb-sm">{{ conn.brick.title }}</div>
        <q-list dense>
          <q-item v-for="c in checks" :key="c.id">
            <q-item-section avatar>
              <q-icon :name="ICONS[c.state]" :color="COLORS[c.state]" />
            </q-item-section>
            <q-item-section>{{ $t(c.key, c.params) }}</q-item-section>
          </q-item>
        </q-list>
        <q-linear-progress v-if="running" indeterminate color="primary" class="q-mt-sm" />
      </q-card-section>
      <q-card-actions align="right">
        <q-btn flat color="primary" icon="help_outline" :label="$t('diag.howTo')" @click="$emit('help')" />
        <q-btn outline color="primary" icon="refresh" :label="$t('diag.again')" :disable="running" @click="run" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref } from 'vue';
import { useConnectionStore } from '@/stores/connection.js';
import { diagnose, pingOf } from '@/lib/diagnose.js';

const model = defineModel({ type: Boolean, default: false });
defineEmits(['help']);
const conn = useConnectionStore();
const checks = ref([]);
const running = ref(false);
const ICONS = { ok: 'check_circle', warn: 'error_outline', fail: 'cancel' };
const COLORS = { ok: 'positive', warn: 'warning', fail: 'negative' };

async function run() {
  running.value = true;
  checks.value = [];
  try {
    const client = conn.nxt;
    checks.value = await diagnose({ support: conn.support, connected: conn.connected && !!client, ping: client ? pingOf(client) : null });
  } finally {
    running.value = false;
  }
}
</script>
