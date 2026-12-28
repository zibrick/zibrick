<template>
  <!-- once after an update: a few new things, each with "Show" that takes you there (lib/news.js) -->
  <q-dialog v-model="news.open" :position="$q.screen.lt.sm ? 'bottom' : 'standard'" @hide="news.markSeen()">
    <q-card class="whats-new">
      <q-card-section class="row items-center no-wrap q-pb-sm">
        <q-icon name="auto_awesome" color="primary" size="md" class="q-mr-sm" />
        <div class="text-h6 col">{{ $t('news.title', { v: news.current }) }}</div>
        <q-btn v-close-popup flat round dense icon="close" :aria-label="$t('common.close')" />
      </q-card-section>
      <q-list separator>
        <q-item v-for="i in items" :key="i.id" class="q-py-md">
          <q-item-section avatar><q-icon :name="i.icon" color="primary" size="md" /></q-item-section>
          <q-item-section>{{ $t(i.key) }}</q-item-section>
          <q-item-section side>
            <q-btn v-close-popup outline dense no-caps color="primary" class="q-px-sm" :label="$t('news.show')" @click="show(i)" />
          </q-item-section>
        </q-item>
      </q-list>
      <q-card-actions align="right">
        <q-btn v-close-popup unelevated color="primary" :label="$t('news.ok')" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed } from 'vue';
import { useQuasar } from 'quasar';
import { useRouter } from 'vue-router';
import { useNewsStore } from '@/stores/news.js';
import { useConnectionStore } from '@/stores/connection.js';
import { useConnectWizard } from '@/stores/connectWizard.js';
import { newsSince, latestNews } from '@/lib/news.js';
import { driveSettingsRequest } from '@/lib/uiBus.js';

const $q = useQuasar();
const router = useRouter();
const news = useNewsStore();
const conn = useConnectionStore();
const wizard = useConnectWizard();
// what is new since last time; opened again from the menu: the latest version's
const items = computed(() => {
  if (!news.open) return [];
  const fresh = newsSince(news.state.seen, news.current, conn.can);
  return fresh.length ? fresh : latestNews(news.current, conn.can);
});

async function show(i) {
  news.dismiss(i.id);
  const s = i.show;
  if (s.wizard) return wizard.show(1);
  if (s.route) await router.push(s.route);
  if (s.sim && !conn.connected && conn.brick.transports.sim) conn.connect('sim').catch(() => {});
  if (s.driveSettings) driveSettingsRequest.value = true;
}
</script>

<style scoped>
.whats-new {
  width: 520px;
  max-width: 100vw;
}
</style>
