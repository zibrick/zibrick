<template>
  <div class="column no-wrap program-side">
    <SimField v-if="fleet.anySim" class="q-mb-sm" />
    <div v-if="!sheet" class="text-subtitle2">{{ $t('blocks.output') }}</div>
    <div ref="outputEl" class="output col">
      <div v-for="(o, i) in program.output" :key="i" :class="['line', o.kind]">
        <q-icon v-if="o.kind === 'say'" name="chat_bubble" size="xs" class="q-mr-xs" />{{ o.text }}
      </div>
      <div v-if="!program.output.length" class="text-grey">{{ $t('blocks.outputEmpty') }}</div>
    </div>
    <template v-if="code">
      <div class="row items-center q-mt-sm q-gutter-sm">
        <div class="text-subtitle2">{{ $t('blocks.code') }}</div>
        <q-btn-toggle
          v-if="langs" :model-value="lang" dense unelevated no-caps size="sm" toggle-color="primary"
          :options="[{ label: 'JavaScript', value: 'js' }, { label: 'Python', value: 'python' }]"
          :aria-label="$t('blocks.codeLang')" @update:model-value="$emit('update:lang', $event)"
        />
      </div>
      <div v-if="langs && lang === 'python'" class="text-caption text-grey">{{ $t('blocks.pythonNote') }}</div>
      <pre class="code col">{{ code }}</pre>
    </template>
  </div>
</template>

<script setup>
import { ref, watch, nextTick, onMounted } from 'vue';
import { useProgramStore } from '../../stores/program.js';
import { useFleetStore } from '../../stores/fleet.js';
import SimField from '../../components/SimField.vue';

// sheet: shown inside the bottom sheet, which has its own title bar
// langs: offer JavaScript / Python (lang, v-model:lang)
defineProps({ code: { type: String, default: '' }, sheet: Boolean, langs: Boolean, lang: { type: String, default: 'js' } });
defineEmits(['update:lang']);
const program = useProgramStore();
const fleet = useFleetStore();
const outputEl = ref(null);

async function scrollDown() {
  await nextTick();
  if (outputEl.value) outputEl.value.scrollTop = outputEl.value.scrollHeight;
}
watch(() => program.output.length, scrollDown);
onMounted(scrollDown);
</script>

<style scoped>
.program-side {
  min-height: 0;
}
.output,
.code {
  overflow-y: auto;
  border: 1px solid rgba(128, 128, 128, 0.3);
  border-radius: 6px;
  padding: 8px;
  font-family: monospace;
  font-size: 13px;
  margin: 0;
  min-height: 80px;
}
.code {
  font-size: 11px;
  white-space: pre;
  overflow-x: auto;
}
.line.say {
  font-size: 16px;
  font-weight: 600;
}
.line.error {
  color: var(--q-negative);
}
.line.info {
  color: grey;
  font-style: italic;
}
</style>
