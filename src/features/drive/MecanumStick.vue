<template>
  <!-- mecanum wheels: the stick moves the robot any way (sideways too), the round buttons turn it while held -->
  <div class="mecanum column items-center">
    <Joystick :deadzone="drive.settings.deadzone" :size="size" @move="(x, y) => input('joystick', 0, y, x)" />
    <div class="row no-wrap q-gutter-md q-mt-sm">
      <q-btn
        v-for="d in [-1, 1]"
        :key="d"
        round
        unelevated
        size="lg"
        :color="turning === d ? 'primary' : 'grey-8'"
        :icon="d < 0 ? 'rotate_left' : 'rotate_right'"
        :aria-label="$t(d < 0 ? 'drive.mecanumTurnLeft' : 'drive.mecanumTurnRight')"
        @pointerdown.prevent="turn(d)"
        @pointerup="turn(0)"
        @pointercancel="turn(0)"
        @pointerleave="turning === d && turn(0)"
        @contextmenu.prevent
      />
    </div>
  </div>
</template>

<script setup>
import { ref, onBeforeUnmount } from 'vue';
import { useRobot } from './useRobot.js';
import Joystick from './Joystick.vue';
import { haptic } from '@/lib/haptics.js';

defineProps({ size: { type: Number, default: 220 } });
const { drive, input } = useRobot();
const turning = ref(0);
function turn(d) {
  if (d) haptic('press');
  turning.value = d;
  input('mecanumTurn', d * 0.7, 0);
}
onBeforeUnmount(() => {
  input('joystick', 0, 0);
  input('mecanumTurn', 0, 0);
});
</script>
