<template>
  <!-- a stick each: robot i follows its own stick here, gamepad i and (1, 2) WASD / the arrows -->
  <div>
    <div class="players" :class="'n' + fleet.robots.length">
      <RobotScope v-for="r in fleet.robots" :key="r.slot" :slot-n="r.slot">
        <PlayerCell :size="stickSize" />
      </RobotScope>
    </div>
    <div class="text-caption text-grey text-center q-mt-md">{{ $t('fleet.perPlayerKeys') }}</div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useQuasar } from 'quasar';
import { useFleetStore } from '@/stores/fleet.js';
import RobotScope from './RobotScope.vue';
import PlayerCell from './PlayerCell.vue';

const $q = useQuasar();
const fleet = useFleetStore();
// two side by side on a phone in landscape and up; four as 2 × 2
const stickSize = computed(() => {
  const n = fleet.robots.length;
  const cols = n === 2 || ($q.screen.width > 900 && n > 2) ? Math.min(n, $q.screen.width > 900 ? n : 2) : 2;
  return Math.max(140, Math.min(240, Math.floor(($q.screen.width - 48) / cols) - 40));
});
</script>

<style scoped>
.players {
  display: grid;
  gap: 16px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  justify-items: center;
}
@media (min-width: 900px) {
  .players.n3 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .players.n4 {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
</style>
