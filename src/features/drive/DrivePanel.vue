<template>
  <div class="row q-col-gutter-md">
    <div class="col-12 col-md-7 column items-center q-gutter-md">
      <q-btn
        color="primary"
        unelevated
        rounded
        icon="sports_esports"
        :label="$t('drive.fullscreenRemote')"
        :size="$q.screen.lt.md ? 'lg' : 'md'"
        class="self-stretch-xs"
        @click="remote = true"
      />

      <SticksToggle />
      <TwinSticks v-if="drive.settings.sticks === 'two'" :size="twinSize" />
      <Joystick v-else :deadzone="drive.settings.deadzone" :size="joySize" @move="(x, y) => drive.setInput('joystick', x, y)" />

      <div class="row q-gutter-sm justify-center">
        <ActionButton color="primary" :size="btnSize" icon="bolt" :label="$t('drive.action')" />
        <q-btn color="negative" :size="btnSize" icon="stop" :label="$t('common.stop')" @click="drive.stopAll()">
          <q-tooltip v-if="!$q.platform.has.touch">{{ $t('drive.stopAllHint') }}</q-tooltip>
        </q-btn>
        <q-btn v-if="conn.can('tone|sounds')" outline :size="btnSize" icon="campaign" :disable="!conn.connected" @click="conn.run((n) => beep(n))">
          <q-tooltip v-if="!$q.platform.has.touch">{{ $t('drive.horn') }}</q-tooltip>
        </q-btn>
      </div>

      <div class="motor-bars row q-gutter-lg justify-center">
        <div v-for="side in ['left', 'right']" :key="side" class="column items-center">
          <div class="bar">
            <div class="fill" :class="drive.out[side] >= 0 ? 'pos' : 'neg'" :style="barStyle(drive.out[side])" />
          </div>
          <div class="text-caption">{{ barLabel(side) }} {{ drive.out[side] }}</div>
        </div>
      </div>
      <div class="text-caption text-grey">
        {{ $t('drive.source', { v: drive.out.source ?? '—' }) }}
        <span v-if="drive.lockedBy"> · {{ $t('drive.lockedBy', { v: drive.lockedBy }) }}</span>
      </div>
    </div>

    <div class="col-12 col-md-5">
      <q-card v-if="conn.isSim" flat bordered class="q-mb-md">
        <q-card-section class="q-pa-sm"><SimField /></q-card-section>
      </q-card>
      <q-card flat bordered>
        <q-card-section class="q-gutter-sm">
          <div class="text-subtitle1">{{ $t('drive.robot') }}</div>
          <q-select
            v-model="drive.settings.robot"
            :options="robotOptions"
            emit-value
            map-options
            outlined
            dense
            :label="$t('drive.model')"
          />
          <div class="text-caption text-grey">
            <template v-if="drive.isCar">{{ $t('drive.motorsInfoCar', { drive: carDrivePorts, steer: portName(drive.robot.steerMotor) }) }}</template>
            <template v-else>{{ $t(drive.robot.actionMotor == null ? 'drive.motorsInfoWheels' : 'drive.motorsInfo', { left: portName(drive.robot.left), right: portName(drive.robot.right), action: portName(drive.robot.actionMotor) }) }}</template>
            <span v-if="drive.settings.wiring"> · {{ $t('wiring.byWizard') }}</span>
          </div>
          <div class="row q-gutter-sm">
            <q-btn outline dense no-caps icon="cable" :label="$t('wiring.open')" @click="wizard.show()" />
            <q-btn v-if="drive.settings.wiring" flat dense no-caps icon="restart_alt" :label="$t('wiring.resetWiring')" @click="drive.settings.wiring = null" />
          </div>
          <!-- a car: the steering end stops are found on connect; again after rebuilding -->
          <div v-if="drive.isCar && conn.can('tacho')" class="row items-center q-gutter-sm">
            <q-btn outline dense no-caps icon="sync_alt" :label="$t('drive.calibrateSteering')" :loading="drive.steering.calibrating" :disable="!conn.connected" @click="drive.calibrateSteering()" />
            <span v-if="drive.steering.range" class="text-caption text-grey">{{ $t('drive.steeringRange', { deg: drive.steering.range }) }}</span>
          </div>

          <div class="q-mt-md">{{ $t('drive.maxSpeedValue', { v: drive.settings.maxSpeed }) }}</div>
          <q-slider v-model="drive.settings.maxSpeed" :min="10" :max="100" :step="5" />
          <div>{{ $t('drive.deadzoneValue', { v: Math.round(drive.settings.deadzone * 100) }) }}</div>
          <q-slider v-model="drive.settings.deadzone" :min="0" :max="0.5" :step="0.01" />
          <q-toggle v-model="drive.settings.invertTurn" :label="$t('drive.invertTurn')" />
          <div v-if="drive.isCar">
            <q-toggle v-model="drive.settings.carSideDrive" :label="$t('drive.carSideDrive')" />
            <div class="text-caption text-grey q-pl-xl">{{ $t('drive.carSideDriveHint') }}</div>
          </div>
        </q-card-section>

        <q-separator />

        <q-card-section class="q-gutter-xs">
          <div class="text-subtitle1">{{ $t('drive.inputs') }}</div>
          <q-toggle v-if="!$q.platform.is.mobile" v-model="drive.settings.keyboard" :label="$t('drive.keyboard')" />
          <q-toggle v-model="drive.settings.gamepad">
            {{ $t('drive.gamepad') }}
            <span class="text-caption text-grey">({{ gamepadName ? shortPad(gamepadName) : $t('drive.gamepadNotFound') }})</span>
          </q-toggle>
          <div v-if="legoRemote.supported" class="q-pl-sm q-pt-xs">
            <div class="row items-center q-gutter-sm no-wrap">
              <q-icon name="settings_remote" size="sm" />
              <span>{{ $t('legoRemote.title') }}</span>
              <template v-if="legoRemote.state.connected">
                <span class="text-caption text-grey ellipsis">{{ legoRemote.state.name }}<template v-if="legoRemote.state.battery != null"> · {{ legoRemote.state.battery }} %</template></span>
                <q-btn flat dense round icon="link_off" @click="legoRemote.disconnect()">
                  <q-tooltip>{{ $t('legoRemote.disconnect') }}</q-tooltip>
                </q-btn>
              </template>
              <q-btn v-else outline dense no-caps icon="bluetooth" :loading="legoRemote.state.connecting" :label="$t('legoRemote.connect')" @click="legoRemote.connect()" />
            </div>
            <div v-if="legoRemote.state.error" class="text-caption text-negative">{{ legoRemote.state.error }}</div>
            <template v-if="legoRemote.state.connected">
              <q-btn-toggle v-model="legoRemote.settings.mode" class="q-mt-xs" dense unelevated toggle-color="primary" no-caps :options="[{ value: 'tank', label: $t('legoRemote.tank') }, { value: 'car', label: $t('legoRemote.car') }]" />
              <div class="text-caption text-grey">{{ $t(legoRemote.settings.mode === 'car' ? 'legoRemote.carHint' : 'legoRemote.tankHint') }}</div>
            </template>
            <div v-else class="text-caption text-grey">{{ $t('legoRemote.hint') }}</div>
          </div>
          <div v-if="tiltAvailable">
            <q-toggle v-model="drive.settings.tilt" :label="$t('drive.tiltToggle')" />
            <div v-if="drive.settings.tilt" class="row items-center q-gutter-sm q-pl-lg">
              <q-btn dense flat icon="my_location" :label="$t('drive.calibrate')" @click="calibrateTilt" />
              <span class="text-caption">{{ $t('drive.sensitivity') }}</span>
              <q-slider v-model="drive.settings.tiltSensitivity" :min="0.5" :max="3" :step="0.1" class="col" />
            </div>
          </div>
        </q-card-section>
      </q-card>

      <MacroCard class="q-mt-md" />
    </div>
    <RemoteControl v-model="remote" />
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { tr } from '@/i18n/index.js';
import { useWiringWizard } from '@/composables/useWiringWizard.js';
import { useDriveStore } from '../../stores/drive.js';
import { useConnectionStore } from '../../stores/connection.js';
import { useLegoRemoteStore } from '../../stores/legoRemote.js';
import { ROBOTS, robotsFor, beep } from '../../lib/robots.js';
import { gamepadName, tiltAvailable, calibrateTilt } from '../../composables/useInputSources.js';
import Joystick from './Joystick.vue';
import TwinSticks from './TwinSticks.vue';
import SticksToggle from './SticksToggle.vue';
import MacroCard from './MacroCard.vue';
import ActionButton from './ActionButton.vue';
import RemoteControl from './RemoteControl.vue';
import SimField from '../../components/SimField.vue';

const $q = useQuasar();
const drive = useDriveStore();
const conn = useConnectionStore();
const legoRemote = useLegoRemoteStore();

const { locale, t } = useI18n();
const wizard = useWiringWizard();
const robotOptions = computed(() => (locale.value, robotsFor(conn.brick.id).map((value) => ({ value, label: tr(ROBOTS[value].title) }))));
const joySize = computed(() => Math.min(300, $q.screen.width - 48));
// a throttle pill (0.42 × size wide) and a steering pill (size wide) side by side
const twinSize = computed(() => Math.min(260, Math.round(($q.screen.width - 72) / 1.42)));
const remote = ref(false);
const btnSize = computed(() => ($q.screen.xs ? 'md' : 'lg'));
const portName = (p) => conn.brick.motorPorts[p] ?? '—';
const carDrivePorts = computed(() => [...new Set([drive.robot.left, drive.robot.right])].map(portName).join(' + '));
// a car shows its speed and steering instead of the left and right side
const barLabel = (side) => (locale.value, drive.isCar ? t(side === 'left' ? 'drive.carSpeed' : 'drive.carSteer') : side === 'left' ? 'L' : 'R');
const shortPad = (id) => id.replace(/\s*\(.*\)\s*/g, ' ').trim().slice(0, 32);

function barStyle(v) {
  const pct = Math.abs(v) / 2;
  return v >= 0 ? { height: pct + '%', bottom: '50%' } : { height: pct + '%', top: '50%' };
}

</script>

<style scoped>
.bar {
  position: relative;
  width: 22px;
  height: 120px;
  border-radius: 4px;
  background: rgba(128, 128, 128, 0.18);
  overflow: hidden;
}
.bar::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 1px;
  background: rgba(128, 128, 128, 0.6);
}
.fill {
  position: absolute;
  left: 0;
  right: 0;
}
.fill.pos {
  background: var(--q-primary); /* forward: the accent */
}
.fill.neg {
  background: #ff8a3d; /* reverse: orange */
}
.self-stretch-xs {
  min-width: 260px;
}
</style>
