<template>
  <!-- several robots (stores/fleet.js): a numbered chip per robot in its color, and "+" to add one.
       Robot 1 is connected with the big button next to it; the others from their chip. -->
  <div class="robot-chips row items-center no-wrap">
    <template v-if="fleet.many">
      <button
        v-for="r in fleet.robots"
        :key="r.slot"
        type="button"
        class="rchip"
        :class="{ on: r.connected, busy: r.status === 'connecting', lost: r.lost && !r.connected }"
        :style="{ '--c': r.color }"
        :aria-label="$t('fleet.robotN', { n: r.slot }) + ': ' + r.name + ', ' + (r.connected ? $t('fleet.connected') : $t('common.notConnected')) + (r.battery ? ', ' + $t('battery.title') + ': ' + r.battery.text : '')"
      >
        {{ r.slot }}
        <!-- on a phone the header has no room for a battery per robot: its level is a dot on the chip -->
        <span v-if="r.battery" class="rbat lt-sm" :class="'bg-' + r.battery.color"></span>
        <q-tooltip>{{ $t('fleet.robotN', { n: r.slot }) }} · {{ r.name }}</q-tooltip>
        <q-menu anchor="bottom middle" self="top middle">
          <div class="q-pa-md column q-gutter-sm" style="min-width: 240px">
            <div class="text-subtitle2">{{ $t('fleet.robotN', { n: r.slot }) }} · {{ tr(r.model.title) }}</div>
            <div class="text-caption text-grey">{{ r.connected ? fleet.conn(r.slot).transportLabel : $t('common.notConnected') }}</div>
            <q-btn v-if="r.battery" flat no-caps align="left" :class="'text-' + r.battery.color" :icon="r.battery.icon" :label="r.battery.text" v-close-popup @click="emit('battery', r.slot)" />
            <!-- robot 1 is connected with the big button next to the chips -->
            <template v-if="r.slot !== 1 && !kid.on">
              <ConnectButton :robot="r.slot" />
              <q-btn flat no-caps color="negative" icon="remove_circle_outline" :label="$t('fleet.remove')" v-close-popup @click="fleet.remove(r.slot)" />
            </template>
          </div>
        </q-menu>
      </button>
    </template>
    <!-- "+": the same connect wizard as robot 1, for a new robot -->
    <q-btn v-if="fleet.canAdd && !kid.on" flat round dense size="sm" icon="add" :aria-label="$t('fleet.add')" @click="wizard.show(0)">
      <q-tooltip>{{ $t('fleet.add') }}</q-tooltip>
    </q-btn>
  </div>
</template>

<script setup>
import { useFleetStore } from '@/stores/fleet.js';
import { tr } from '@/i18n/index.js';
import ConnectButton from './ConnectButton.vue';
import { useKidStore } from '@/stores/kid.js';
import { useConnectWizard } from '@/stores/connectWizard.js';

const emit = defineEmits(['battery']);
const fleet = useFleetStore();
const kid = useKidStore();
const wizard = useConnectWizard();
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
  position: relative;
  cursor: pointer;
}
.rbat {
  position: absolute;
  right: -3px;
  bottom: -3px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 2px solid #000;
}
.rchip.on {
  background: var(--c);
  color: #000;
}
.rchip.busy {
  border-style: dashed;
  animation: rchip-pulse 1s ease-in-out infinite;
}
/* the link dropped by itself: red until it's connected again */
.rchip.lost {
  border-color: var(--stop);
  color: var(--stop);
  animation: rchip-pulse 1s ease-in-out infinite;
}
@keyframes rchip-pulse {
  50% {
    opacity: 0.45;
  }
}
@media (prefers-reduced-motion: reduce) {
  .rchip.busy,
  .rchip.lost {
    animation: none;
  }
}
.rchip:focus-visible {
  outline: 2px solid var(--c);
  outline-offset: 2px;
}
</style>
