<template>
  <!-- a big slider for a finger: −1..1, the middle is 0; with spring it goes back to 0 when let go -->
  <div
    ref="track"
    class="sslider"
    :class="{ horizontal, active: dragging }"
    role="slider"
    tabindex="0"
    :aria-label="label"
    aria-valuemin="-100"
    aria-valuemax="100"
    :aria-valuenow="Math.round(value * 100)"
    :style="{ '--c': color }"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
    @lostpointercapture="onUp"
    @keydown="onKey"
  >
    <div class="mid" />
    <div class="fill" :style="fillStyle" />
    <div class="knob" :style="knobStyle" />
  </div>
</template>

<script setup>
import { ref, computed, onBeforeUnmount } from 'vue';

const props = defineProps({
  value: { type: Number, default: 0 },
  spring: { type: Boolean, default: true },
  horizontal: { type: Boolean, default: false },
  color: { type: String, default: 'var(--q-primary)' },
  label: { type: String, default: '' },
});
const emit = defineEmits(['input', 'hold']);
const track = ref(null);
const dragging = ref(false);
let pointerId = null;

const pct = computed(() => Math.max(-1, Math.min(1, props.value)) * 50);
const knobStyle = computed(() => (props.horizontal ? { left: `${50 + pct.value}%` } : { top: `${50 - pct.value}%` }));
const fillStyle = computed(() => {
  const a = Math.abs(pct.value);
  if (props.horizontal) return { left: `${pct.value < 0 ? 50 + pct.value : 50}%`, width: `${a}%` };
  return { top: `${pct.value > 0 ? 50 - pct.value : 50}%`, height: `${a}%` };
});

function update(e) {
  const r = track.value.getBoundingClientRect();
  const k = props.horizontal ? ((e.clientX - r.left) / r.width) * 2 - 1 : 1 - ((e.clientY - r.top) / r.height) * 2;
  let v = Math.max(-1, Math.min(1, k * 1.08)); // a little extra: full power before the very end
  if (Math.abs(v) < 0.06) v = 0;
  emit('input', Math.round(v * 100) / 100);
}
function onDown(e) {
  if (pointerId !== null) return;
  pointerId = e.pointerId;
  dragging.value = true;
  track.value.setPointerCapture(e.pointerId);
  emit('hold', true);
  update(e);
}
function onMove(e) {
  if (dragging.value && e.pointerId === pointerId) update(e);
}
function onUp(e) {
  if (!dragging.value || (e && e.pointerId !== pointerId)) return;
  pointerId = null;
  dragging.value = false;
  emit('hold', false);
  if (props.spring) emit('input', 0);
}
function onKey(e) {
  const up = props.horizontal ? 'ArrowRight' : 'ArrowUp';
  const down = props.horizontal ? 'ArrowLeft' : 'ArrowDown';
  if (e.key === up || e.key === down) {
    e.preventDefault();
    e.stopPropagation();
    emit('input', Math.max(-1, Math.min(1, Math.round((props.value + (e.key === up ? 0.1 : -0.1)) * 10) / 10)));
  } else if (e.key === 'Home' || e.key === '0') emit('input', 0);
}
onBeforeUnmount(() => dragging.value && (emit('hold', false), props.spring && emit('input', 0)));
</script>

<style scoped>
.sslider {
  position: relative;
  width: 88px;
  height: 260px;
  border: 2px solid var(--line-strong);
  border-radius: 44px;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  cursor: grab;
  overflow: hidden;
  background: color-mix(in srgb, var(--c) 6%, transparent);
}
.sslider.horizontal {
  width: 260px;
  height: 88px;
}
.sslider.active {
  border-color: var(--c);
  cursor: grabbing;
}
.sslider:focus-visible {
  outline: 2px solid var(--c);
  outline-offset: 3px;
}
.mid {
  position: absolute;
  left: 12%;
  right: 12%;
  top: 50%;
  height: 2px;
  background: var(--line-strong);
}
.horizontal .mid {
  top: 12%;
  bottom: 12%;
  left: 50%;
  right: auto;
  width: 2px;
  height: auto;
}
.fill {
  position: absolute;
  left: 0;
  right: 0;
  background: color-mix(in srgb, var(--c) 35%, transparent);
}
.horizontal .fill {
  top: 0;
  bottom: 0;
  right: auto;
}
.knob {
  position: absolute;
  left: 50%;
  width: 64px;
  height: 64px;
  margin: -32px 0 0 -32px;
  border-radius: 50%;
  background: var(--c);
  box-shadow: 0 0 16px color-mix(in srgb, var(--c) 60%, transparent);
}
.horizontal .knob {
  top: 50%;
}
</style>
