<template>
  <!-- the steps of a long connect (a client that reports onprogress: Pybricks sends its program) -->
  <div v-if="items.length" class="conn-progress" role="status" aria-live="polite">
    <div v-for="it in items" :key="it.slot" class="cp-card">
      <div class="cp-title">
        <span v-if="fleet.many" class="cp-robot" :style="{ background: ROBOT_COLORS[it.slot] }">{{ it.slot }}</span>
        {{ $t('progress.title') }}
      </div>
      <div v-for="s in STEPS" :key="s" class="cp-step" :class="state(it, s)">
        <q-icon :name="state(it, s) === 'done' ? 'check' : state(it, s) === 'now' ? 'arrow_right' : 'radio_button_unchecked'" size="18px" />
        <span>{{ $t(`progress.${s}`) }}</span>
        <span v-if="s === 'upload' && it.p.step === 'upload' && it.p.total" class="cp-num">{{ Math.round((100 * it.p.done) / it.p.total) }}%</span>
      </div>
      <q-linear-progress :value="value(it.p)" color="primary" track-color="transparent" class="q-mt-sm" />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useFleetStore, ROBOT_COLORS } from '../stores/fleet.js';
import { useConnectionStore } from '../stores/connection.js';

// link: the transport opens (before the first report); then the client's own steps
const STEPS = ['link', 'upload', 'start'];
const fleet = useFleetStore();

const items = computed(() =>
  fleet.settings.robots
    .map((slot) => ({ slot, c: useConnectionStore(slot) }))
    .filter(({ c }) => c.status === 'connecting' && c.progress)
    .map(({ slot, c }) => ({ slot, p: c.progress })),
);

function state(it, s) {
  const now = STEPS.indexOf(it.p.step);
  const i = STEPS.indexOf(s);
  return i < now ? 'done' : i === now ? 'now' : 'next';
}

function value(p) {
  if (p.step === 'upload') return 0.1 + 0.8 * (p.total ? p.done / p.total : 0);
  return p.step === 'start' ? 0.95 : 0.05;
}
</script>

<style scoped>
.conn-progress {
  position: fixed;
  top: 64px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 6500;
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: min(360px, calc(100vw - 24px));
  pointer-events: none;
}
.cp-card {
  background: #101018;
  border: 1px solid var(--line-strong);
  clip-path: var(--chamfer);
  padding: 12px 16px;
}
.body--light .cp-card {
  background: #fff;
}
.cp-title {
  font-family: var(--font-display);
  font-weight: 700;
  margin-bottom: 6px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.cp-robot {
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  color: #000;
  font-size: 12px;
}
.cp-step {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  line-height: 1.6;
}
.cp-step.next {
  color: var(--muted);
}
.cp-step.now {
  font-weight: 700;
}
.cp-num {
  margin-left: auto;
  font-family: var(--font-mono);
}
</style>
