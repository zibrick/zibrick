<template>
  <!-- the brick's buttons laid out as on the brick itself -->
  <div v-if="kind === 'ev3'" class="ev3">
    <button type="button" class="b back" :aria-label="$t('screen.exit')" @click="emit('press', 'exit')"><q-icon name="undo" /></button>
    <!-- as on the EV3 (from a photo): wide Up and Down narrowing outwards, their sharp corners cut at 45°, round-ended Left and
         Right sticking out at the sides, the square Enter in the middle -->
    <svg class="pad" viewBox="0 0 120 100" role="group">
      <path v-for="b in EV3_PAD" :key="b.name" class="b" :d="b.d" role="button" tabindex="0" :aria-label="$t('screen.' + b.name)"
        @click="emit('press', b.name)" @keydown.enter.prevent="emit('press', b.name)" @keydown.space.prevent="emit('press', b.name)" />
    </svg>
  </div>
  <div v-else class="nxt">
    <div class="row items-center no-wrap nxt-row">
      <button type="button" class="b tri left" :aria-label="$t('screen.left')" @click="emit('press', 'left')" />
      <button type="button" class="b orange" :aria-label="$t('screen.enter')" @click="emit('press', 'enter')" />
      <button type="button" class="b tri right" :aria-label="$t('screen.right')" @click="emit('press', 'right')" />
    </div>
    <button type="button" class="b exit" :aria-label="$t('screen.exit')" @click="emit('press', 'exit')" />
  </div>
</template>

<script setup>
defineProps({ kind: { type: String, default: 'nxt' } });
const EV3_PAD = [
  { name: 'up', d: 'M31.2,30 L88.8,30 L92.8,26.1 L80,4 L40,4 L27.2,26.1 Z' },
  { name: 'down', d: 'M31.2,70 L88.8,70 L92.8,73.9 L80,96 L40,96 L27.2,73.9 Z' },
  { name: 'left', d: 'M41,33 L41,67 L19,67 A17,17 0 0 1 19,33 Z' },
  { name: 'right', d: 'M79,33 L101,33 A17,17 0 0 1 101,67 L79,67 Z' },
  { name: 'enter', d: 'M49,36 h22 a3,3 0 0 1 3,3 v22 a3,3 0 0 1 -3,3 h-22 a3,3 0 0 1 -3,-3 v-22 a3,3 0 0 1 3,-3 Z' },
];
const emit = defineEmits(['press']);
</script>

<style scoped>
.b {
  border: 0;
  padding: 0;
  cursor: pointer;
  color: var(--q-primary);
  background: color-mix(in srgb, var(--q-primary) 16%, #1a1c24);
  transition: background 0.08s;
  -webkit-tap-highlight-color: transparent;
}
.b:hover {
  background: color-mix(in srgb, var(--q-primary) 30%, #1a1c24);
}
.b:active {
  background: var(--q-primary);
}
.b:focus-visible {
  outline: 2px solid var(--q-primary);
  outline-offset: 2px;
}

/* EV3: Back up on the left, the pad drawn in SVG */
.ev3 {
  position: relative; /* the pad centred; Back sits in its empty top-left corner, as on the brick */
  display: flex;
  justify-content: center;
}
.back {
  position: absolute;
  left: 0;
  top: 0;
  z-index: 1;
  width: 50px;
  height: 38px;
  font-size: 22px;
  clip-path: polygon(0 0, 100% 0, 100% 70%, 78% 100%, 0 100%);
}
.pad {
  width: min(260px, 62vw);
  overflow: visible;
}
path.b {
  fill: color-mix(in srgb, var(--q-primary) 16%, #1a1c24);
  stroke: color-mix(in srgb, var(--q-primary) 55%, transparent);
  stroke-width: 0.6;
  outline: none;
}
path.b:hover {
  fill: color-mix(in srgb, var(--q-primary) 30%, #1a1c24);
}
path.b:active {
  fill: var(--q-primary);
}
path.b:focus-visible {
  stroke: var(--q-primary);
  stroke-width: 1.6;
}

/* NXT: two triangles round the orange square, the dark Exit below */
.nxt {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.nxt-row {
  gap: 14px;
}
.tri {
  width: 56px;
  height: 64px;
}
.tri.left {
  clip-path: polygon(100% 0, 100% 100%, 0 50%);
}
.tri.right {
  clip-path: polygon(0 0, 100% 50%, 0 100%);
}
.orange {
  width: 72px;
  height: 72px;
  border-radius: 8px;
  background: var(--q-primary);
}
.orange:hover {
  background: color-mix(in srgb, var(--q-primary) 80%, white);
}
.orange:active {
  background: color-mix(in srgb, var(--q-primary) 60%, black);
}
.exit {
  width: 72px;
  height: 30px;
  border-radius: 4px;
  background: #2b2e38;
}
.exit:hover {
  background: #3a3e4a;
}
.exit:active {
  background: #555a68;
}
</style>
