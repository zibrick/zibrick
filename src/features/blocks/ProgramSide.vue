<template>
  <div class="column no-wrap program-side">
    <SimField v-if="conn.isSim" class="q-mb-sm" />
    <div v-if="!sheet" class="text-subtitle2">{{ $t('blocks.output') }}</div>
    <div ref="outputEl" class="output col">
      <div v-for="(o, i) in program.output" :key="i" :class="['line', o.kind]">
        <q-icon v-if="o.kind === 'say'" name="chat_bubble" size="xs" class="q-mr-xs" />{{ o.text }}
      </div>
      <div v-if="!program.output.length" class="text-grey">{{ $t('blocks.outputEmpty') }}</div>
    </div>
    <template v-if="code">
      <div class="text-subtitle2 q-mt-sm">{{ $t('blocks.code') }}</div>
      <pre class="code col">{{ code }}</pre>
    </template>
  </div>
</template>

<script setup>
import { ref, watch, nextTick, onMounted } from 'vue';
import { useProgramStore } from '../../stores/program.js';
import { useConnectionStore } from '../../stores/connection.js';
import SimField from '../../components/SimField.vue';

// sheet: shown inside the bottom sheet, which has its own title bar
defineProps({ code: { type: String, default: '' }, sheet: Boolean });
const program = useProgramStore();
const conn = useConnectionStore();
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
