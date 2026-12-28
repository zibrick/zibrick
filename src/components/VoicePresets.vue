<template>
  <!-- ready-made voices as big picture buttons: for children who can't read -->
  <div class="voice-presets row q-gutter-xs">
    <button
      v-for="(p, id) in VOICE_PRESETS"
      :key="id"
      class="choice"
      :class="{ on: current === id }"
      :aria-label="$t('voice.presets.' + id)"
      :title="$t('voice.presets.' + id)"
      :aria-pressed="current === id"
      @click="emit('pick', id)"
    >
      <q-icon :name="p.icon" />
    </button>
    <slot />
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { VOICE_PRESETS, presetOf } from '@/lib/voiceFx.js';

const props = defineProps({ voice: { type: Object, default: null } });
const emit = defineEmits(['pick']);
const current = computed(() => presetOf(props.voice));
</script>

<style scoped>
.choice {
  min-width: 52px;
  height: 52px;
  padding: 0 10px;
  border: 1px solid rgba(128, 128, 128, 0.45);
  background: transparent;
  color: inherit;
  cursor: pointer;
  clip-path: var(--chamfer-sm);
}
.choice .q-icon {
  font-size: 28px;
}
.choice.on {
  outline: 3px solid var(--accent);
  outline-offset: -3px;
  background-color: var(--accent-soft);
}
.voice-presets :slotted(.choice) {
  min-width: 52px;
}
</style>
