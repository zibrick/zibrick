<template>
  <svg :viewBox="`0 0 ${w} ${h}`" preserveAspectRatio="none" class="spark">
    <polyline v-if="points" :points="points" fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke" />
  </svg>
</template>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  values: { type: Array, required: true },
  max: { type: Number, default: 120 },
});
const w = 120;
const h = 30;

const points = computed(() => {
  const v = props.values;
  if (v.length < 2) return '';
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  const span = hi - lo || 1;
  const step = w / (props.max - 1);
  const off = w - (v.length - 1) * step;
  return v.map((y, i) => `${(off + i * step).toFixed(1)},${(h - 2 - ((y - lo) / span) * (h - 4)).toFixed(1)}`).join(' ');
});
</script>

<style scoped>
.spark {
  width: 100%;
  height: 40px;
  color: var(--q-primary);
}
</style>
