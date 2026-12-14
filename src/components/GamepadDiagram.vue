<template>
  <!-- the gamepad as it looks (lib/gamepadArt.js: PlayStation, Xbox or Nintendo; unknown pads: their buttons
       by number): held buttons light up, mapped ones are outlined, `focus` glows, the driving stick is marked;
       a click picks a button -->
  <svg class="pad" :viewBox="PAD_VIEWBOX" role="img" :aria-label="$t('pad.diagram')">
    <path v-if="art.body" class="body" :d="art.body" />
    <rect v-else class="body" x="8" y="8" width="304" height="184" rx="20" />
    <g
      v-for="p in art.parts"
      :key="p.i"
      class="btn"
      :class="{ held: held.has(p.i), mapped: mappedTo[p.i], focus: focus === p.i, pickable: pickable && p.i >= 0, drives: p.stick === driveAxis }"
      @click="p.i >= 0 && emit('pick', p.i)"
      @mouseenter="emit('hover', p.i >= 0 ? p.i : null)"
      @mouseleave="emit('hover', null)"
    >
      <title v-if="p.i >= 0">{{ name(p.i) }}{{ mappedTo[p.i] ? ' — ' + $t('pad.' + mappedTo[p.i]) : '' }}</title>
      <circle v-if="p.kind === 'circle'" class="shape" :cx="p.x" :cy="p.y" :r="p.r" />
      <rect v-else-if="p.kind === 'rect'" class="shape" :x="p.x - p.w / 2" :y="p.y - p.h / 2" :width="p.w" :height="p.h" :rx="p.rx" />
      <path v-else class="shape" :d="p.d" />
      <circle v-if="p.stick != null" class="nub" :cx="p.x + (axes[p.stick] ?? 0) * 9" :cy="p.y + (axes[p.stick + 1] ?? 0) * 9" r="9" />
      <path v-else-if="p.glyph" class="glyph" :class="{ solid: ARROWS.includes(p.glyph) }" :d="glyphPath(p.glyph, p.x, p.y)" :style="p.color && { stroke: p.color }" />
      <text v-else-if="p.font !== 0" :x="p.x" :y="p.y" :font-size="p.font ?? 10" :style="p.color && { fill: p.color }">{{ name(p.i) }}</text>
    </g>
  </svg>
</template>

<script setup>
import { computed } from 'vue';
import { buttonName, padFamily } from '../lib/gamepadMap.js';
import { PAD_VIEWBOX, padLayout, glyphPath } from '../lib/gamepadArt.js';

const props = defineProps({
  pad: { type: Object, default: null }, // { id, standard, axes, buttons: [{ pressed, value }] }
  map: { type: Object, required: true }, // action → button index
  focus: { type: Number, default: null },
  stick: { type: String, default: 'left' },
  pickable: { type: Boolean, default: false },
});
const emit = defineEmits(['pick', 'hover']);

const ARROWS = ['up', 'down', 'left', 'right'];
const id = computed(() => props.pad?.id ?? '');
const standard = computed(() => props.pad?.standard ?? true);
const art = computed(() => padLayout(padFamily(id.value, standard.value), props.pad?.buttons.length ?? 12));
const name = (i) => buttonName(i, id.value, standard.value);
const axes = computed(() => props.pad?.axes ?? []);
const driveAxis = computed(() => (props.stick === 'right' ? 2 : 0));
const held = computed(() => new Set((props.pad?.buttons ?? []).map((b, i) => (b.pressed ? i : -1)).filter((i) => i >= 0)));
const mappedTo = computed(() => Object.fromEntries(Object.entries(props.map).filter(([, b]) => b != null).map(([a, b]) => [b, a])));
</script>

<style scoped>
.pad {
  display: block;
  width: 100%;
  max-width: 440px;
  margin: 0 auto;
  user-select: none;
}
.body {
  fill: rgba(128, 128, 128, 0.1);
  stroke: rgba(128, 128, 128, 0.55);
  stroke-width: 1.2;
}
.shape {
  fill: var(--q-dark-page, #0d0d13);
  stroke: rgba(128, 128, 128, 0.6);
  stroke-width: 1;
  stroke-linejoin: round;
  transition: fill 0.08s;
}
:global(.body--light) .shape {
  fill: #fff;
}
.btn text {
  fill: currentColor;
  text-anchor: middle;
  dominant-baseline: central;
  font-family: 'JetBrains Mono', monospace;
  font-weight: 700;
  pointer-events: none;
}
.glyph {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linejoin: round;
  stroke-linecap: round;
  pointer-events: none;
}
.glyph.solid {
  fill: currentColor;
  stroke-width: 0.8;
}
.btn.mapped .shape,
.btn.drives .shape {
  stroke: var(--q-primary);
}
.btn.drives .shape {
  stroke-width: 2;
}
.btn:not(.mapped) text,
.btn:not(.mapped) .glyph {
  opacity: 0.5;
}
.btn.held .shape {
  fill: var(--q-primary);
}
.btn.held text,
.btn.held .glyph {
  fill: #000 !important;
  stroke: #000 !important;
}
.btn.held .glyph:not(.solid) {
  fill: none !important;
}
.btn.held text {
  stroke: none !important;
}
.btn.focus .shape {
  stroke: var(--q-primary);
  stroke-width: 2.5;
  filter: drop-shadow(0 0 4px var(--q-primary));
}
.btn.pickable {
  cursor: pointer;
}
.btn.pickable:hover .shape {
  stroke: var(--q-primary);
  stroke-width: 2;
}
.nub {
  fill: rgba(128, 128, 128, 0.55);
  pointer-events: none;
}
.btn.drives .nub {
  fill: var(--q-primary);
}
.btn.held .nub {
  fill: #000;
}
</style>
