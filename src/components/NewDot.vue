<template>
  <!-- a small pulsing dot on a new button (lib/news.js); gone once the button is tapped -->
  <span v-if="news.dotShown(id)" class="new-dot" :aria-label="$t('news.dot')" />
</template>

<script setup>
import { useNewsStore } from '@/stores/news.js';

defineProps({ id: { type: String, required: true } });
const news = useNewsStore();
</script>

<style scoped>
.new-dot {
  position: absolute;
  top: -2px;
  right: -2px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--q-primary);
  box-shadow: 0 0 0 0 var(--q-primary);
  animation: new-dot 1.6s ease-out infinite;
  pointer-events: none;
  z-index: 1;
}
@keyframes new-dot {
  0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--q-primary) 70%, transparent); }
  100% { box-shadow: 0 0 0 10px transparent; }
}
@media (prefers-reduced-motion: reduce) {
  .new-dot { animation: none; }
}
</style>
