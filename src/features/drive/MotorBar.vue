<template>
  <!-- a motor's power −100..100 as a bar growing from the middle: up / right = forward -->
  <div class="motor-bar" :class="horizontal ? 'h' : 'v'" :style="horizontal ? { width: length + 'px' } : { height: length + 'px', width: BAR_WIDTH + 'px' }">
    <div class="track">
      <div class="fill" :class="value >= 0 ? 'pos' : 'neg'" :style="fill" />
    </div>
    <div class="label text-caption"><span>{{ label }}</span> <span>{{ value }}</span></div>
  </div>
</template>

<script>
// a standing bar is this wide whatever its label says ("L 0" or "L -100"), so the stick
// beside it never moves; DriveView keeps this much room for it
export const BAR_WIDTH = 52;
</script>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  value: { type: Number, default: 0 },
  label: { type: String, default: '' },
  horizontal: { type: Boolean, default: false }, // steering: left − / right +
  length: { type: Number, default: 160 },
});
const fill = computed(() => {
  const pct = Math.min(100, Math.abs(props.value)) / 2 + '%';
  const pos = props.value >= 0;
  return props.horizontal
    ? { width: pct, [pos ? 'left' : 'right']: '50%', top: 0, bottom: 0 }
    : { height: pct, [pos ? 'bottom' : 'top']: '50%', left: 0, right: 0 };
});
</script>

<style scoped>
.motor-bar {
  display: flex;
  align-items: center;
  gap: 4px;
}
.motor-bar.v {
  flex-direction: column;
}
.motor-bar.h {
  flex-direction: column;
}
.track {
  position: relative;
  flex: 1;
  border-radius: 4px;
  background: rgba(128, 128, 128, 0.18);
  overflow: hidden;
}
.v .track {
  width: 18px;
}
.h .track {
  height: 14px;
  width: 100%;
  flex: none;
}
/* the middle: zero */
.track::after {
  content: '';
  position: absolute;
  background: rgba(128, 128, 128, 0.6);
}
.v .track::after {
  left: 0;
  right: 0;
  top: 50%;
  height: 1px;
}
.h .track::after {
  top: 0;
  bottom: 0;
  left: 50%;
  width: 1px;
}
.fill {
  position: absolute;
}
.fill.pos {
  background: var(--q-primary); /* forward / right: the accent */
}
.fill.neg {
  background: #ff8a3d; /* reverse / left: orange */
}
.label {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  text-align: center;
}
.v .label {
  /* the name above the number: fits the fixed width */
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  line-height: 1.2;
  overflow: hidden;
}
</style>
