<template>
  <!-- several robots (stores/fleet.js): a numbered chip per robot in its color, and "+" to add one.
       Robot 1 is connected with the big button next to it; the others from their chip. -->
  <div class="robot-chips row items-center no-wrap">
    <template v-if="fleet.many">
      <!-- robot 1 is connected with the big button next to it: its chip only shows the state -->
      <component
        :is="r.slot === 1 ? 'span' : 'button'"
        v-for="r in fleet.robots"
        :key="r.slot"
        :type="r.slot === 1 ? undefined : 'button'"
        class="rchip"
        :class="{ on: r.connected, busy: r.status === 'connecting' }"
        :style="{ '--c': r.color }"
        :aria-label="$t('fleet.robotN', { n: r.slot }) + ': ' + r.name + ', ' + (r.connected ? $t('fleet.connected') : $t('common.notConnected'))"
      >
        {{ r.slot }}
        <q-tooltip>{{ $t('fleet.robotN', { n: r.slot }) }} · {{ r.name }}</q-tooltip>
        <q-menu v-if="r.slot !== 1" anchor="bottom middle" self="top middle">
          <div class="q-pa-md column q-gutter-sm" style="min-width: 240px">
            <div class="text-subtitle2">{{ $t('fleet.robotN', { n: r.slot }) }} · {{ tr(r.model.title) }}</div>
            <div class="text-caption text-grey">{{ r.connected ? fleet.conn(r.slot).transportLabel : $t('common.notConnected') }}</div>
            <ConnectButton :robot="r.slot" />
            <q-btn flat no-caps color="negative" icon="remove_circle_outline" :label="$t('fleet.remove')" v-close-popup @click="fleet.remove(r.slot)" />
          </div>
        </q-menu>
      </component>
    </template>
    <q-btn v-if="fleet.canAdd" flat round dense size="sm" icon="add" :aria-label="$t('fleet.add')">
      <q-tooltip>{{ $t('fleet.add') }}</q-tooltip>
      <q-menu>
        <q-list dense style="min-width: 240px; max-height: 60vh" class="scroll">
          <q-item-label header>{{ $t('fleet.addTitle') }}</q-item-label>
          <q-item v-for="m in models" :key="m.id" v-close-popup clickable @click="add(m.id)">
            <q-item-section>{{ tr(m.title) }}</q-item-section>
          </q-item>
        </q-list>
      </q-menu>
    </q-btn>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useQuasar } from 'quasar';
import { useFleetStore } from '@/stores/fleet.js';
import { tr } from '@/i18n/index.js';
import ConnectButton from './ConnectButton.vue';

const $q = useQuasar();
const fleet = useFleetStore();
const models = computed(() => [...fleet.extraModels].sort((a, b) => tr(a.title).localeCompare(tr(b.title))));

// add the robot and connect it right away (the browser's chooser opens still within the click):
// next to a simulated robot 1 — on the simulator's field too
async function add(model) {
  const slot = fleet.add(model);
  if (!slot) return;
  const c = fleet.conn(slot);
  const kinds = Object.keys(c.brick.transports);
  const real = kinds.find((k) => k !== 'sim' && c.support[k]);
  const kind = fleet.conn(1).isSim || !real ? (kinds.includes('sim') ? 'sim' : null) : real;
  if (!kind) return;
  try {
    await c.connect(kind);
  } catch (e) {
    if (e.name !== 'NotFoundError') $q.notify({ type: 'negative', message: e.message, timeout: 6000 });
  }
}
</script>

<style scoped>
.robot-chips {
  gap: 4px;
}
.rchip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 2px solid var(--c);
  background: transparent;
  color: var(--c);
  font-family: var(--font-mono);
  font-weight: 700;
  font-size: 13px;
  line-height: 1;
  padding: 0;
}
button.rchip {
  cursor: pointer;
}
.rchip.on {
  background: var(--c);
  color: #000;
}
.rchip.busy {
  border-style: dashed;
}
.rchip:focus-visible {
  outline: 2px solid var(--c);
  outline-offset: 2px;
}
</style>
