<template>
  <!-- a big slider for a finger: position −1..1; with spring it goes back to `rest` when let go -->
  <div
    ref="track"
    class="sslider"
    :class="{ horizontal, active: dragging }"
    role="slider"
    tabindex="0"
    :aria-label="label"
    :aria-valuemin="min"
    :aria-valuemax="max"
    :aria-valuenow="shown"
    :style="{ '--c': color }"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
    @lostpointercapture="onUp"
    @keydown="onKey"
  >
    <div class="mid" :style="midStyle" />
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
  rest: { type: Number, default: 0 }, // the position it springs back to (value 0, or the min)
  min: { type: Number, default: -100 },
  max: { type: Number, default: 100 },
  shown: { type: Number, default: 0 }, // the value in min..max, for screen readers
});
const emit = defineEmits(['input', 'hold']);
const track = ref(null);
const dragging = ref(false);
let pointerId = null;

// positions as percent of the track from the low end
const at = (p) => (Math.max(-1, Math.min(1, p)) + 1) * 50;
const pct = computed(() => at(props.value));
const restPct = computed(() => at(props.rest));
// the knob's centre travels between KNOB px from either end, so the whole knob stays inside
const KNOB = 32;
const place = (p) => `calc(${KNOB}px + (100% - ${2 * KNOB}px) * ${p / 100})`;
const span = (p) => `calc((100% - ${2 * KNOB}px) * ${p / 100})`;
const knobStyle = computed(() => (props.horizontal ? { left: place(pct.value) } : { top: place(100 - pct.value) }));
const midStyle = computed(() => (props.horizontal ? { left: place(restPct.value) } : { top: place(100 - restPct.value) }));
const fillStyle = computed(() => {
  const lo = Math.min(pct.value, restPct.value);
  const a = Math.abs(pct.value - restPct.value);
  if (props.horizontal) return { left: place(lo), width: span(a) };
  return { top: place(100 - lo - a), height: span(a) };
});

function update(e) {
  const r = track.value.getBoundingClientRect();
  const along = props.horizontal ? (e.clientX - r.left - KNOB) / (r.width - 2 * KNOB) : 1 - (e.clientY - r.top - KNOB) / (r.height - 2 * KNOB);
  const k = along * 2 - 1;
  let v = Math.max(-1, Math.min(1, k));
  if (Math.abs(v - props.rest) < 0.06) v = props.rest;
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
  if (props.spring) emit('input', props.rest);
}
function onKey(e) {
  const up = props.horizontal ? 'ArrowRight' : 'ArrowUp';
  const down = props.horizontal ? 'ArrowLeft' : 'ArrowDown';
  if (e.key === up || e.key === down) {
    e.preventDefault();
    e.stopPropagation();
    emit('input', Math.max(-1, Math.min(1, Math.round((props.value + (e.key === up ? 0.1 : -0.1)) * 10) / 10)));
  } else if (e.key === 'Home' || e.key === '0') emit('input', props.rest);
}
onBeforeUnmount(() => dragging.value && (emit('hold', false), props.spring && emit('input', props.rest)));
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
