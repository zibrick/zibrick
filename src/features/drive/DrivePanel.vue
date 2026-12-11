<template>
  <div>
    <!-- several robots: which one the stick drives (or all at once), or a stick each -->
    <div v-if="fleet.many" class="robot-bar row items-center justify-center q-gutter-sm q-mb-md">
      <q-btn-toggle
        v-if="!fleet.settings.perPlayer"
        v-model="fleet.settings.target"
        unelevated
        no-caps
        toggle-color="primary"
        :options="targetOptions"
      >
        <template v-for="r in fleet.robots" :key="r.slot" #[`r${r.slot}`]>
          <span class="dot" :style="{ background: r.color }" />
          <span class="q-ml-xs">{{ r.slot }} · {{ shortName(r) }}</span>
        </template>
      </q-btn-toggle>
      <q-toggle v-model="fleet.settings.perPlayer" icon="groups" :label="$t('fleet.perPlayer')">
        <q-tooltip>{{ $t('fleet.perPlayerHint') }}</q-tooltip>
      </q-toggle>
    </div>

    <PlayersView v-if="fleet.many && fleet.settings.perPlayer" />
    <RobotScope v-else :key="viewSlot" :slot-n="viewSlot">
      <DriveView :all="all" />
    </RobotScope>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useFleetStore } from '@/stores/fleet.js';
import DriveView from './DriveView.vue';
import PlayersView from './PlayersView.vue';
import RobotScope from './RobotScope.vue';

const { t, locale } = useI18n();
const fleet = useFleetStore();
const all = computed(() => fleet.many && fleet.settings.target === 'all');
// "all" shows robot 1's controls; one robot shows its own
const viewSlot = computed(() => (fleet.many && typeof fleet.settings.target === 'number' && fleet.settings.robots.includes(fleet.settings.target) ? fleet.settings.target : 1));
const shortName = (r) => (r.name.length > 16 ? `${r.name.slice(0, 15)}…` : r.name);
const targetOptions = computed(() => (locale.value, [
  ...fleet.robots.map((r) => ({ value: r.slot, slot: `r${r.slot}`, attrs: { 'aria-label': t('fleet.robotN', { n: r.slot }) } })),
  { value: 'all', label: t('fleet.all'), icon: 'all_inclusive', disable: fleet.connectedSlots.length < 2 },
]));
</script>

<style scoped>
.dot {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
}
</style>
