<template>
  <!-- a kit's brick in thin lines (lib/kitArt.js, loaded the first time one is shown), or an icon -->
  <span class="kit-pic" :style="{ height: size }">
    <span v-if="svg" class="kit-svg" v-html="svg" />
    <q-icon v-else :name="icon || 'smart_toy'" :size="size" />
  </span>
</template>

<script setup>
import { computed, ref } from 'vue';

const props = defineProps({ art: { type: String, default: null }, icon: { type: String, default: null }, size: { type: String, default: '64px' } });
const arts = ref(cache);
const svg = computed(() => (props.art ? arts.value?.[props.art] : null));
if (!cache) load().then((a) => (arts.value = a));
</script>

<script>
let cache = null;
let loading = null;
function load() {
  loading ??= import('../lib/kitArt.js').then((m) => (cache = m.KIT_ART));
  return loading;
}
</script>

<style scoped>
.kit-pic {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--q-primary);
}
.kit-svg,
.kit-svg :deep(svg) {
  display: block;
  height: 100%;
  width: auto;
  max-width: 100%;
  overflow: visible;
}
.kit-svg :deep(.kf) {
  fill: var(--kit-fill, #0d0d13);
}
</style>
