<template>
  <!-- one row of tiles; a loop tile shows its own row inside a bracket (recursive) -->
  <template v-for="(tile, i) in list" :key="tile.id">
    <!-- while dragging: the gap where the tile will land -->
    <div v-if="isDrop(i)" :ref="(el) => tag(el, { kind: 'slot', list, index: i })" class="tile slot active drop-gap"><div class="tile-body" /></div>
    <div
      v-if="!TILES[tile.type]?.body"
      :ref="(el) => tag(el, { kind: 'tile', list, index: i, tile })"
      class="tile"
      :class="tileClass(tile)"
      :style="tileStyle(tile)"
      role="button"
      tabindex="0"
      :aria-label="$t('tiles.t.' + tile.type)"
      :aria-pressed="selected === tile"
      @click.stop="$emit('select', tile, list, i)"
      @keydown.enter.space.prevent.stop="$emit('select', tile, list, i)"
    >
      <div class="tile-body">
        <q-icon :name="TILES[tile.type].icon" class="tile-icon" />
        <TileBadge :tile="tile" :ports="ports" />
      </div>
    </div>
    <div v-else class="loop row no-wrap items-center" :class="{ dragging: dragging === tile }" :style="{ '--cat': CATS[TILES[tile.type].cat].color }">
      <div :ref="(el) => tag(el, { kind: 'tile', list, index: i, tile })" class="tile loop-head" :class="tileClass(tile)" :style="tileStyle(tile)" role="button" tabindex="0" :aria-label="$t('tiles.t.' + tile.type)" :aria-pressed="selected === tile" @click.stop="$emit('select', tile, list, i)" @keydown.enter.space.prevent.stop="$emit('select', tile, list, i)">
        <div class="tile-body">
          <q-icon :name="TILES[tile.type].icon" class="tile-icon" />
          <TileBadge :tile="tile" :ports="ports" />
        </div>
      </div>
      <TileRow
        :list="tile.body"
        in-loop
        :selected="selected"
        :cursor="cursor"
        :running="running"
        :ports="ports"
        :drop-at="dropAt"
        :dragging="dragging"
        @select="(...a) => $emit('select', ...a)"
        @slot="(...a) => $emit('slot', ...a)"
      />
      <div :ref="(el) => tag(el, { kind: 'slot', list, index: i + 1 })" class="tile loop-end"><div class="tile-body" /></div>
    </div>
  </template>
  <button
    :ref="(el) => tag(el, { kind: 'slot', list, index: list.length })"
    class="tile slot"
    :class="{ active: isDrop(list.length) || (!dropAt && cursor && cursor.list === list && cursor.index === list.length), empty: inLoop && !list.length }"
    :aria-label="$t('tiles.addHere')"
    @click.stop="$emit('slot', list, list.length)"
  >
    <div class="tile-body"><q-icon name="add" /></div>
  </button>
</template>
<script setup>
import { TILES, CATS } from './tiles.js';
import TileBadge from './TileBadge.vue';
import { tag } from './tileDrag.js';

defineOptions({ name: 'TileRow' });
const props = defineProps({
  list: { type: Array, required: true },
  selected: { type: Object, default: null },
  cursor: { type: Object, default: null },
  running: { type: String, default: null },
  ports: { type: Object, required: true },
  inLoop: { type: Boolean, default: false }, // the row inside a loop: empty, it asks for tiles
  dropAt: { type: Object, default: null }, // while dragging: { list, index } where the tile would land
  dragging: { type: Object, default: null }, // the tile being dragged
});
defineEmits(['select', 'slot']);

const tileClass = (tile) => ({ selected: props.selected === tile, running: props.running === tile.id, dragging: props.dragging === tile });
// the gap before tile i (the end of the list lights its + instead)
const isDrop = (i) => !!props.dropAt && props.dropAt.list === props.list && props.dropAt.index === i;
const tileStyle = (tile) => ({ '--cat': CATS[TILES[tile.type].cat].color });
</script>
