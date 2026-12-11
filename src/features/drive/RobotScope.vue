<template>
  <!-- the Drive tab's pieces inside work with robot `slotN` (useRobot.js) -->
  <slot />
</template>

<script setup>
import { provideRobot } from './useRobot.js';

const props = defineProps({ slotN: { type: Number, default: 1 } });
provideRobot(props.slotN);
</script>
