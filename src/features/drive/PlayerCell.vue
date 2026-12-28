<template>
  <!-- one player's robot: its color and name, its stick, Action and Stop -->
  <div class="cell column items-center q-gutter-sm" :style="{ '--c': color }">
    <div class="name row items-center no-wrap">
      <span class="num">{{ robotN }}</span>
      <span class="ellipsis q-ml-sm">{{ name }}</span>
    </div>
    <MecanumStick v-if="drive.isMecanum" :size="size" />
    <Joystick v-else :axis="drive.robot.train ? 'y' : 'both'" :deadzone="drive.settings.deadzone" :size="size" @move="(x, y) => input('joystick', x, y)" />
    <div class="row q-gutter-sm">
      <ActionButton color="primary" size="md" icon="bolt" :label="$t('drive.action')" />
      <q-btn color="negative" size="md" icon="stop" :aria-label="$t('common.stop')" @click="stop()" />
    </div>
    <div v-if="!conn.connected" class="text-caption text-grey">{{ $t('common.notConnected') }}</div>
    <div v-else-if="drive.lockedBy" class="text-caption text-grey">{{ $t('drive.lockedBy', { v: drive.lockedBy }) }}</div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount } from 'vue';
import { tr } from '@/i18n/index.js';
import { ROBOT_COLORS } from '@/stores/fleet.js';
import { useRobot } from './useRobot.js';
import Joystick from './Joystick.vue';
import MecanumStick from './MecanumStick.vue';
import ActionButton from './ActionButton.vue';

defineProps({ size: { type: Number, default: 200 } });
const { slot: robotN, drive, conn, input, stop } = useRobot();
const color = ROBOT_COLORS[robotN];
const name = computed(() => conn.device?.name ?? tr(conn.brick.title));
onBeforeUnmount(() => input('joystick', 0, 0));
</script>

<style scoped>
.cell {
  border: 2px solid var(--c);
  border-radius: 16px;
  padding: 12px;
  width: 100%;
  max-width: 320px;
}
.name {
  max-width: 100%;
  font-family: var(--font-display);
}
.num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--c);
  color: #000;
  font-family: var(--font-mono);
  font-weight: 700;
}
</style>
