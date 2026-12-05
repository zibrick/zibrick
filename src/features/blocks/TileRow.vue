<template>
  <!-- one row of tiles; a loop tile shows its own row inside a bracket (recursive) -->
  <template v-for="(tile, i) in list" :key="tile.id">
    <div v-if="!TILES[tile.type]?.body" class="tile" :class="tileClass(tile)" :style="tileStyle(tile)" @click.stop="$emit('select', tile, list, i)">
      <div class="tile-body">
        <q-icon :name="TILES[tile.type].icon" class="tile-icon" />
        <TileBadge :tile="tile" :ports="ports" />
      </div>
    </div>
    <div v-else class="loop row no-wrap items-center" :style="{ '--cat': CATS[TILES[tile.type].cat].color }">
      <div class="tile loop-head" :class="tileClass(tile)" :style="tileStyle(tile)" @click.stop="$emit('select', tile, list, i)">
        <div class="tile-body">
          <q-icon :name="TILES[tile.type].icon" class="tile-icon" />
          <TileBadge :tile="tile" :ports="ports" />
        </div>
      </div>
      <TileRow :list="tile.body" :selected="selected" :cursor="cursor" :running="running" :ports="ports" @select="(...a) => $emit('select', ...a)" @slot="(...a) => $emit('slot', ...a)" />
      <div class="tile loop-end"><div class="tile-body" /></div>
    </div>
  </template>
  <button class="tile slot" :class="{ active: cursor && cursor.list === list && cursor.index === list.length }" :aria-label="$t('tiles.addHere')" @click.stop="$emit('slot', list, list.length)">
    <div class="tile-body"><q-icon name="add" /></div>
  </button>
</template>

<script setup>
import { TILES, CATS } from './tiles.js';
import TileBadge from './TileBadge.vue';

defineOptions({ name: 'TileRow' });
const props = defineProps({
  list: { type: Array, required: true },
  selected: { type: Object, default: null },
  cursor: { type: Object, default: null },
  running: { type: String, default: null },
  ports: { type: Object, required: true },
});
defineEmits(['select', 'slot']);

const tileClass = (tile) => ({ selected: props.selected === tile, running: props.running === tile.id });
const tileStyle = (tile) => ({ '--cat': CATS[TILES[tile.type].cat].color });
</script>
