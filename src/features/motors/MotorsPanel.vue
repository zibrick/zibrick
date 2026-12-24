<template>
  <ConnectPrompt v-if="!conn.connected" />
  <div v-else class="row" :class="$q.screen.xs ? 'q-col-gutter-sm' : 'q-col-gutter-md'">
    <div v-for="(m, i) in motors.motors" :key="m.name" class="col-12 col-md-4">
      <q-card flat bordered>
        <q-card-section>
          <div class="row items-center">
            <div class="text-h6">{{ $t('motors.motor', { name: m.name }) }}</div>
            <q-space />
            <q-badge v-if="m.state" :color="m.state.runState ? 'positive' : 'grey-7'">
              {{ m.state.runState ? $t('motors.running') : $t('motors.idle') }}
            </q-badge>
          </div>

          <div class="q-mt-md">{{ $t('motors.powerValue', { v: m.power }) }}</div>
          <q-slider
            :model-value="m.power"
            :min="-100"
            :max="100"
            :step="5"
            label
            markers
            :marker-labels="{ '-100': '-100', 0: '0', 100: '100' }"
            class="q-px-sm"
            :disable="!conn.connected"
            @update:model-value="(v) => motors.setPower(i, v)"
          />
          <div class="row q-gutter-sm preset-row">
            <q-btn dense outline label="-100" :disable="!conn.connected" @click="motors.setPower(i, -100)" />
            <q-btn dense outline label="-50" :disable="!conn.connected" @click="motors.setPower(i, -50)" />
            <q-btn :aria-label="$t('common.stop')" dense color="negative" icon="stop" :disable="!conn.connected" @click="motors.setPower(i, 0)" />
            <q-btn dense outline label="50" :disable="!conn.connected" @click="motors.setPower(i, 50)" />
            <q-btn dense outline label="100" :disable="!conn.connected" @click="motors.setPower(i, 100)" />
          </div>
        </q-card-section>

        <template v-if="conn.can('tacho')">
        <q-separator />

        <q-card-section>
          <div class="text-subtitle2">{{ $t('motors.rotate') }}</div>
          <div class="row q-gutter-sm items-center">
            <q-input v-model.number="rot[i].deg" type="number" inputmode="numeric" dense outlined :label="$t('motors.degrees')" style="width: 110px" />
            <q-input v-model.number="rot[i].power" type="number" inputmode="numeric" dense outlined :label="$t('motors.power')" style="width: 100px" />
            <q-btn :aria-label="$t('motors.rotate')" dense color="primary" icon="rotate_right" :disable="!conn.connected" @click="motors.rotate(i, rot[i].deg, rot[i].power)" />
          </div>
          <div class="text-caption text-grey q-mt-xs">{{ $t('motors.rotateHint') }}</div>
        </q-card-section>

        <q-separator />

        <q-card-section v-if="m.state" class="tacho">
          <div class="row items-center">
            <div class="col">
              <div class="text-caption text-grey">{{ $t('motors.angle') }}</div>
              <div class="text-h5">{{ m.state.rotationCount }}°</div>
            </div>
            <div class="col">
              <div class="text-caption text-grey">{{ $t('motors.rotations') }}</div>
              <div class="text-h5">{{ (m.state.rotationCount / 360).toFixed(2) }}</div>
            </div>
            <!-- the hub measures how hard the motor works (Pybricks: mN·m) -->
            <div v-if="m.state.load != null" class="col">
              <div class="text-caption text-grey">{{ $t('motors.load') }}</div>
              <div class="text-h5">
                {{ Math.abs(m.state.load) }}<span class="text-caption"> mN·m</span>
                <q-badge v-if="m.state.stalled" color="negative" class="q-ml-xs" :label="$t('motors.stalled')" />
              </div>
            </div>
            <q-btn :aria-label="$t('motors.resetTacho')" flat round icon="restart_alt" :disable="!conn.connected" @click="motors.resetTacho(i)">
              <q-tooltip>{{ $t('motors.resetTacho') }}</q-tooltip>
            </q-btn>
          </div>
          <div class="text-caption text-grey">
            {{ $t('motors.stateLine', { power: m.state.power, tacho: m.state.tachoCount, limit: m.state.tachoLimit || '∞' }) }}
          </div>
        </q-card-section>
        <q-card-section v-else class="text-grey text-caption">{{ $t('motors.connectHint') }}</q-card-section>
        </template>
      </q-card>
    </div>
  </div>
</template>

<script setup>
import ConnectPrompt from '@/components/ConnectPrompt.vue';
import { reactive } from 'vue';
import { useMotorsStore } from '../../stores/motors.js';
import { useConnectionStore } from '../../stores/connection.js';
import { useWhileMounted } from '../../composables/useWhileMounted.js';

const motors = useMotorsStore();
const conn = useConnectionStore();
// rotate-by-degrees settings per motor port (as many as the brick model has)
const rot = reactive(Array.from({ length: 8 }, () => ({ deg: 360, power: 60 })));

useWhileMounted(() => motors.watch());
</script>
