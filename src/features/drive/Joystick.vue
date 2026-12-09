<template>
  <div
    ref="pad"
    class="joystick"
    :class="[{ active: dragging }, 'axis-' + axis]"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
    @lostpointercapture="onUp"
  >
    <div v-if="axis === 'both'" class="ring" :style="{ width: deadzonePx + 'px', height: deadzonePx + 'px' }" />
    <div v-if="axis !== 'y'" class="cross h" />
    <div v-if="axis !== 'x'" class="cross v" />
    <div class="knob" :style="knobStyle" />
  </div>
</template>

<script setup>
import { ref, computed, onBeforeUnmount } from 'vue';
import { haptic } from '@/lib/haptics.js';

const props = defineProps({
  deadzone: { type: Number, default: 0.15 },
  size: { type: Number, default: 260 },
  // 'x' / 'y': a slider-like stick that moves only sideways / only up and down (two-stick driving)
  axis: { type: String, default: 'both' },
});
const emit = defineEmits(['move']);

const pad = ref(null);
const dragging = ref(false);
let full = false;
let pointerId = null; // follow only the first finger; others may press buttons
const pos = ref({ x: 0, y: 0 }); // -1..1, y up positive

const deadzonePx = computed(() => props.size * props.deadzone);
const thinPx = computed(() => `${Math.round(props.size * 0.42)}px`); // a one-axis stick is a long pill
const knobStyle = computed(() => {
  const r = props.size / 2 - 30;
  return { transform: `translate(${pos.value.x * r}px, ${-pos.value.y * r}px)` };
});

function update(e) {
  const rect = pad.value.getBoundingClientRect();
  const r = Math.max(rect.width, rect.height) / 2 - 30;
  let x = (e.clientX - rect.left - rect.width / 2) / r;
  let y = -(e.clientY - rect.top - rect.height / 2) / r;
  if (props.axis === 'x') y = 0;
  if (props.axis === 'y') x = 0;
  const m = Math.hypot(x, y);
  if (m > 1) {
    x /= m;
    y /= m;
  }
  // a short buzz when the stick reaches full speed (once, until it comes back a little)
  if (m >= 0.98 && !full) haptic('edge');
  if (m >= 0.98) full = true;
  else if (m < 0.85) full = false;
  pos.value = { x, y };
  emit('move', x, y);
}

function onDown(e) {
  if (pointerId !== null) return;
  pointerId = e.pointerId;
  dragging.value = true;
  pad.value.setPointerCapture(e.pointerId);
  haptic('tap');
  full = false;
  update(e);
}
function onMove(e) {
  if (dragging.value && e.pointerId === pointerId) update(e);
}
function onUp(e) {
  if (!dragging.value || (e && e.pointerId !== pointerId)) return;
  pointerId = null;
  dragging.value = false;
  pos.value = { x: 0, y: 0 };
  emit('move', 0, 0);
}

// taken away while held (sticks switched, another tab): its finger's "up" never comes
onBeforeUnmount(() => dragging.value && emit('move', 0, 0));

defineExpose({ pos });
</script>

<style scoped>
.joystick {
  position: relative;
  width: v-bind('size + "px"');
  height: v-bind('size + "px"');
  border-radius: 50%;
  background: radial-gradient(circle, var(--accent-soft) 0, transparent 70%);
  border: 2px solid var(--line-strong, rgba(128, 128, 128, 0.4));
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: grab;
}
.joystick.axis-x {
  height: v-bind(thinPx);
  border-radius: 999px;
}
.joystick.axis-y {
  width: v-bind(thinPx);
  border-radius: 999px;
}
.joystick.active {
  cursor: grabbing;
  border-color: var(--q-primary);
}
.ring {
  position: absolute;
  border-radius: 50%;
  border: 1px solid var(--line, rgba(128, 128, 128, 0.4));
}
.cross {
  position: absolute;
  background: var(--line, rgba(128, 128, 128, 0.25));
}
.cross.h {
  width: 100%;
  height: 1px;
}
.cross.v {
  width: 1px;
  height: 100%;
}
.knob {
  position: absolute;
  width: 60px;
  height: 60px;
  border-radius: 50%;
  background: var(--q-primary);
  box-shadow: 0 0 0 8px var(--accent-soft), 0 0 28px var(--accent-glow);
  transition: transform 0.05s linear;
}
.joystick:not(.active) .knob {
  transition: transform 0.2s ease-out;
}
</style>
