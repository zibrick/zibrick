<template>
  <!-- the tile's settings at a glance: speed picture, a number, a port, a color -->
  <div v-if="parts.length" class="tile-badge row no-wrap items-center justify-center">
    <template v-for="(p, i) in parts" :key="i">
      <q-icon v-if="p.icon" :name="p.icon" size="14px" />
      <span v-else-if="p.color" class="dot" :style="{ background: p.color }" />
      <span v-else>{{ p.text }}</span>
    </template>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { TILES } from './tiles.js';
import { VOICE_PRESETS, presetOf } from '@/lib/voiceFx.js';
import { SPEED_ICONS, DOT_COLORS } from './tileStyle.js';

const props = defineProps({ tile: { type: Object, required: true }, ports: { type: Object, required: true } });

const parts = computed(() => {
  const t = props.tile;
  return TILES[t.type].params.map((p) => {
    const v = t[p.key];
    switch (p.kind) {
      case 'speed': return { icon: SPEED_ICONS[v] };
      case 'dir': return { icon: v > 0 ? 'rotate_right' : 'rotate_left' };
      case 'side': return { icon: v > 0 ? 'east' : 'west' };
      case 'motorPort': return { text: props.ports.motor[v] ?? '?' };
      case 'port': return { text: props.ports.sensor[v] ?? '?' };
      case 'color': return { color: DOT_COLORS[v] };
      case 'note': return { text: v.slice(0, 1) };
      case 'clip': return v ? { icon: 'graphic_eq' } : { text: '?' };
      case 'voice': return v ? { icon: VOICE_PRESETS[presetOf(v)]?.icon ?? 'tune' } : null;
      default: return { text: TILES[t.type].body ? `×${v}` : String(v) };
    }
  }).filter(Boolean);
});
</script>
