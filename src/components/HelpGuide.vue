<template>
  <!-- what a model needs: browsers, then one section per way of connecting it (lib/help.js) -->
  <div class="help">
    <p v-html="$t(guide.platforms, { name })" />
    <template v-for="(s, i) in guide.sections" :key="i">
      <div v-if="s.title" class="text-subtitle1">{{ s.title.startsWith('help.') ? $t(s.title) : s.title }}</div>
      <ol v-if="s.steps">
        <li v-for="k in s.steps" :key="k" v-html="$t(k, { name })" />
      </ol>
      <p v-if="s.note" v-html="$t(s.note, { name })" />
      <pre v-if="s.code">{{ s.code.replace('{relogin}', $t('help.relogin')) }}</pre>
      <p v-if="s.after" v-html="$t(s.after, { name })" />
    </template>
    <p v-if="guide.beta" v-html="$t('help.betaNote')" />
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { tr } from '@/i18n/index.js';
import { helpFor } from '@/lib/help.js';

const props = defineProps({ brick: { type: Object, required: true } });
const { locale } = useI18n();
const guide = computed(() => helpFor(props.brick));
const name = computed(() => (locale.value, tr(props.brick.title)));
</script>

<style scoped>
.help pre {
  background: rgba(128, 128, 128, 0.15);
  padding: 8px;
  border-radius: 4px;
  font-size: 12px;
  white-space: pre-wrap;
  overflow-x: auto;
}
</style>
