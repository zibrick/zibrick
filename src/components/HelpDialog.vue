<template>
  <q-dialog v-model="model" :maximized="$q.screen.xs">
    <q-card style="max-width: 680px" :class="{ 'safe-area-dialog': $q.screen.xs }">
      <q-card-section class="text-h6">{{ $t('help.titleFor', { name }) }}</q-card-section>
      <q-card-section class="q-pt-none help">
        <HelpGuide :brick="conn.brick" />

        <div class="text-subtitle1">{{ $t('help.mobileTitle') }}</div>
        <ul>
          <li>{{ $t('help.mobile1') }}</li>
          <li>{{ $t('help.mobile2') }}</li>
          <li>{{ $t('help.mobile3') }}</li>
        </ul>

        <div class="text-subtitle1">{{ $t('help.controlsTitle') }}</div>
        <ul>
          <li>{{ $t('help.controls1') }}</li>
          <li>{{ $t('help.controls2') }}</li>
          <li>{{ $t('help.controls3') }}</li>
        </ul>
        <p v-if="guide.footer" class="text-caption text-grey">{{ $t(guide.footer) }}</p>
      </q-card-section>
      <q-card-actions align="right">
        <q-btn flat color="primary" icon="network_check" :label="$t('diag.title')" @click="$emit('check')" />
        <q-btn v-close-popup flat :label="$t('help.ok')" color="primary" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useConnectionStore } from '@/stores/connection.js';
import { tr } from '@/i18n/index.js';
import { helpFor } from '@/lib/help.js';
import HelpGuide from './HelpGuide.vue';

const model = defineModel({ type: Boolean });
defineEmits(['check']);
const conn = useConnectionStore();
const { locale } = useI18n();
const guide = computed(() => helpFor(conn.brick));
const name = computed(() => (locale.value, tr(conn.brick.title)));
</script>

<style scoped>
</style>
