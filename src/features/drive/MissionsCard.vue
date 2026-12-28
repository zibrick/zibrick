<template>
  <!-- missions on the simulator field (stores/missions.js): pick one, collect the stars -->
  <q-card flat bordered>
    <q-card-section class="q-pb-sm">
      <div class="row items-center">
        <div v-if="!noTitle" class="text-subtitle1">{{ $t('missions.title') }}</div>
        <q-space />
        <span class="text-caption text-grey"><q-icon name="star" color="amber" /> {{ ms.total }} / {{ ms.MISSIONS.length * 3 }}</span>
      </div>

      <!-- a running mission -->
      <div v-if="ms.current" class="q-mt-sm">
        <div class="row items-center no-wrap q-gutter-sm">
          <div class="mission-no">{{ index + 1 }}</div>
          <div class="col">
            <div class="text-weight-bold">{{ $t(`missions.${ms.current.id}.title`) }}</div>
            <div class="text-caption text-grey">{{ $t(`missions.${ms.current.id}.hint`) }}</div>
          </div>
        </div>
        <div class="row items-center q-gutter-sm q-mt-sm">
          <span v-if="ms.current.stars.length" class="text-body2"><q-icon name="star" color="amber" /> {{ ms.state.got.size }} / {{ ms.current.stars.length }}</span>
          <span class="text-body2 mono"><q-icon name="timer" /> {{ ms.state.elapsed.toFixed(1) }} {{ $t('missions.sec') }}</span>
          <q-space />
          <q-btn outline dense no-caps icon="replay" :label="$t('missions.restart')" @click="ms.restart()" />
          <q-btn flat dense round icon="close" :aria-label="$t('missions.exit')" @click="ms.stop()" />
        </div>
      </div>

      <!-- the list: big numbered buttons with the best stars -->
      <div v-else class="missions-grid q-mt-sm">
        <button v-for="(m, i) in ms.MISSIONS" :key="m.id" type="button" class="mission-btn" :aria-label="$t(`missions.${m.id}.title`)" @click="ms.start(m.id)">
          <span class="num">{{ i + 1 }}</span>
          <span class="stars">
            <q-icon v-for="k in 3" :key="k" :name="k <= (ms.best.stars[m.id] ?? 0) ? 'star' : 'star_border'" :color="k <= (ms.best.stars[m.id] ?? 0) ? 'amber' : 'grey-7'" size="14px" />
          </span>
          <q-tooltip>{{ $t(`missions.${m.id}.title`) }}</q-tooltip>
        </button>
      </div>
    </q-card-section>

    <!-- won -->
    <q-dialog :model-value="ms.status === 'won'" persistent>
      <q-card class="text-center q-pa-md won-card">
        <div class="text-h5 q-mb-sm">{{ $t('missions.won') }}</div>
        <div class="won-stars">
          <q-icon v-for="k in 3" :key="k" :name="k <= ms.result ? 'star' : 'star_border'" :color="k <= ms.result ? 'amber' : 'grey-7'" size="56px" />
        </div>
        <div class="text-caption text-grey q-mt-sm">{{ $t('missions.time', { s: ms.state.elapsed.toFixed(1) }) }}</div>
        <div class="row q-gutter-sm justify-center q-mt-md">
          <q-btn outline no-caps icon="replay" :label="$t('missions.again')" @click="ms.restart()" />
          <q-btn v-if="index < ms.MISSIONS.length - 1" color="primary" unelevated no-caps icon-right="arrow_forward" :label="$t('missions.next')" @click="ms.next()" />
          <q-btn v-else color="primary" unelevated no-caps icon="check" :label="$t('missions.finish')" @click="ms.stop()" />
        </div>
      </q-card>
    </q-dialog>
  </q-card>
</template>

<script setup>
import { computed } from 'vue';
import { useMissionsStore } from '@/stores/missions.js';

// noTitle: under a tab with the same name (DriveView)
defineProps({ noTitle: { type: Boolean, default: false } });

const ms = useMissionsStore();
const index = computed(() => ms.MISSIONS.findIndex((m) => m.id === ms.currentId));
</script>

<style scoped>
.missions-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(64px, 1fr));
  gap: 8px;
}
.mission-btn {
  min-height: 64px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  background: transparent;
  border: 1px solid var(--line-strong, rgba(128, 128, 128, 0.4));
  color: inherit;
  cursor: pointer;
  font: inherit;
}
.mission-btn:hover {
  border-color: var(--q-primary);
}
.mission-btn .num,
.mission-no {
  font-family: var(--font-display);
  font-size: 24px;
  font-weight: 700;
  color: var(--q-primary);
}
.mission-no {
  width: 40px;
  text-align: center;
}
.mono {
  font-family: var(--font-mono, monospace);
}
.won-card {
  min-width: 280px;
}
</style>
