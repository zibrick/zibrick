<template>
  <!-- two-stick driving: the left stick is the throttle (up / down), the right one steers; swapped for left-handers -->
  <div class="twin" :class="{ split, swap: drive.settings.sticksSwap }">
    <div class="stick column items-center">
      <!-- mecanum: the left stick moves forward and sideways -->
      <Joystick v-if="drive.isMecanum" axis="both" :deadzone="drive.settings.deadzone" :size="Math.round(size * 0.7)" @move="(x, y) => set(null, y, x)" />
      <Joystick v-else axis="y" :deadzone="drive.settings.deadzone" :size="size" @move="(x, y) => set(null, y)" />
      <div class="text-caption text-grey q-mt-xs">{{ $t(drive.isMecanum ? 'drive.mecanumMove' : 'drive.carSpeed') }}</div>
    </div>
    <slot />
    <div class="stick column items-center">
      <Joystick axis="x" :deadzone="drive.settings.deadzone" :size="size" @move="(x) => set(x, null)" />
      <div class="text-caption text-grey q-mt-xs">{{ $t(drive.isCar ? 'drive.carSteer' : 'drive.twinTurn') }}</div>
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount } from 'vue';
import { useRobot } from './useRobot.js';
import Joystick from './Joystick.vue';

defineProps({
  size: { type: Number, default: 220 },
  split: { type: Boolean, default: false }, // sticks at the edges, the slot (buttons) between them
});
const { drive, input } = useRobot();
// one input source for both sticks: the drive store mixes x and y as for one stick
const pos = { x: 0, y: 0, side: 0 };
function set(x, y, side) {
  if (x != null) pos.x = x;
  if (y != null) pos.y = y;
  if (side != null) pos.side = side;
  input('twinStick', pos.x, pos.y, pos.side);
}
// after a stop the other stick doesn't bring back the old throttle or steering
const offStop = drive.onStop(() => (pos.x = pos.y = pos.side = 0));
onBeforeUnmount(() => {
  offStop?.();
  input('twinStick', 0, 0);
});
</script>

<style scoped>
.twin {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 24px;
}
.twin.swap {
  flex-direction: row-reverse;
}
.twin.split {
  width: 100%;
  justify-content: space-between;
}
</style>
