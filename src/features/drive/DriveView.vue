<template>
  <div class="row q-col-gutter-md">
    <div class="col-12 col-md-7 column items-center q-gutter-md">
      <div class="row no-wrap items-center q-gutter-sm self-stretch-xs justify-center">
        <q-btn
          color="primary"
          unelevated
          rounded
          icon="sports_esports"
          :label="$t('drive.fullscreenRemote')"
          :size="$q.screen.lt.md ? 'lg' : 'md'"
          class="col-grow-xs"
          @click="remote = true"
        />
        <q-btn v-if="!kid.on" outline round :size="$q.screen.lt.md ? 'lg' : 'md'" icon="tune" :aria-label="$t('drive.settings')" @click="openSettings">
          <NewDot id="remotes" />
          <q-tooltip v-if="!$q.platform.has.touch">{{ $t('drive.settings') }}</q-tooltip>
        </q-btn>
      </div>

      <!-- a car finds its steering end stops after connecting: the sticks and the voice wait meanwhile -->
      <q-banner v-if="drive.steering.calibrating" class="bg-info text-white self-stretch" rounded>
        <template #avatar><q-spinner size="sm" /></template>
        {{ $t('drive.calibratingWait') }}
      </q-banner>
      <!-- "stuck" and "tipping over" show as a big alert over the app (components/BigAlert.vue) -->
      <SticksToggle v-if="!train && !kid.on" :swap-one="drive.isCar" />
      <!-- the joystick, with the microphone for voice driving in its corner -->
      <!-- motor power next to the stick: a tank's sides left and right of it (like its tracks);
           a car's steering above it and its speed on the throttle hand's side (left, or right
           for the swapped sticks of a left-hander), as the train's one motor -->
      <div class="column items-center">
        <MotorBar v-if="drive.isCar" horizontal class="q-mb-sm" :value="drive.out.right" :label="barLabel('right')" :length="Math.min(joySize, 260)" />
        <div class="row no-wrap items-center q-gutter-sm">
          <MotorBar v-if="!throttleRight" :value="drive.out.left" :label="barLabel('left')" :length="barLength" />
          <div class="stick-wrap">
            <TwinSticks v-if="drive.settings.sticks === 'two' && !train" :size="twinSize" />
            <MecanumStick v-else-if="drive.isMecanum" :size="joySize" />
            <Joystick v-else :axis="train ? 'y' : 'both'" :deadzone="drive.settings.deadzone" :size="joySize" @move="(x, y) => input('joystick', x, y)" />
            <MicButton class="stick-mic" :size="$q.screen.lt.sm ? 'md' : 'lg'" />
          </div>
          <MotorBar v-if="!train && !drive.isCar" :value="drive.out.right" :label="barLabel('right')" :length="barLength" />
          <MotorBar v-if="throttleRight" :value="drive.out.left" :label="barLabel('left')" :length="barLength" />
        </div>
      </div>

      <div v-if="drive.isMecanum && !kid.on" class="text-caption text-grey text-center q-mt-sm mec-hint" style="max-width: 360px">{{ $t('drive.mecanumHint') }}</div>

      <!-- voice driving on: what was heard, and what to say -->
      <template v-if="voice.listening.value">
        <q-chip color="primary" text-color="dark" icon="mic" clickable @click="voice.stop">
          {{ voice.heard.value || $t('drive.voiceListening') }}
        </q-chip>
        <div class="text-caption text-grey text-center voice-hint">{{ $t(train ? 'drive.voiceHintTrain' : drive.isCar ? 'drive.voiceHintCar' : 'drive.voiceHint') }}</div>
      </template>

      <div class="row q-gutter-sm justify-center">
        <ActionButton color="primary" :size="btnSize" icon="bolt" :label="$t('drive.action')" />
        <q-btn color="negative" :size="btnSize" icon="stop" :label="$t('common.stop')" @click="stop()">
          <q-tooltip v-if="!$q.platform.has.touch">{{ $t('drive.stopAllHint') }}</q-tooltip>
        </q-btn>
        <q-btn :aria-label="$t('drive.horn')" v-if="conn.can('tone|sounds')" outline :size="btnSize" icon="campaign" :disable="!conn.connected" @click="horn()">
          <q-tooltip v-if="!$q.platform.has.touch">{{ $t('drive.horn') }}</q-tooltip>
        </q-btn>
        <!-- turbo: held — full speed, speeding up smoothly -->
        <q-btn
          v-if="drive.settings.maxSpeed < 100"
          :outline="!drive.turbo"
          color="warning"
          :size="btnSize"
          icon="rocket_launch"
          :disable="!conn.connected"
          :aria-label="$t('drive.turbo')"
          @pointerdown="drive.turbo = true"
          @pointerup="drive.turbo = false"
          @pointerleave="drive.turbo = false"
          @pointercancel="drive.turbo = false"
          @contextmenu.prevent
        >
          <q-tooltip v-if="!$q.platform.has.touch">{{ $t('drive.turboHint') }}</q-tooltip>
        </q-btn>
      </div>

      <!-- "Repeat after me": drive, and the drive becomes a program of tiles (robot 1, one robot) -->
      <q-btn
        v-if="recorder.available.value && slot === 1 && !all && !kid.on"
        :outline="!recorder.recording.value"
        :color="recorder.recording.value ? 'negative' : 'primary'"
        :class="{ 'rec-pulse': recorder.recording.value }"
        no-caps
        :size="btnSize"
        :icon="recorder.recording.value ? 'stop_circle' : 'fiber_manual_record'"
        :label="recorder.recording.value ? $t('record.stop', { s: recorder.seconds.value }) : $t('record.start')"
        :disable="!conn.connected && !recorder.recording.value"
        @click="toggleRecord"
      >
        <q-tooltip v-if="!$q.platform.has.touch">{{ $t('record.hint') }}</q-tooltip>
      </q-btn>

      <div v-if="!kid.on" class="text-caption text-grey">
        {{ $t('drive.source', { v: drive.out.source ?? '—' }) }}
        <span v-if="drive.lockedBy"> · {{ $t('drive.lockedBy', { v: drive.lockedBy }) }}</span>
      </div>
    </div>

    <div class="col-12 col-md-5">
      <q-card v-if="fleet.anySim" flat bordered class="q-mb-md">
        <q-card-section class="q-pa-sm"><SimField :robot="slot" /></q-card-section>
      </q-card>
      <!-- missions and macros: one at a time under the field, a tab each (only macros without the simulator) -->
      <template v-if="slot === 1 && !all && !kid.on">
        <q-tabs v-if="conn.isSim" v-model="pane" dense no-caps inline-label align="left" active-color="primary" indicator-color="primary" class="pane-tabs q-mb-sm">
          <q-tab name="missions" icon="flag" :label="$t('missions.title')" />
          <q-tab name="macros" icon="fiber_manual_record" :label="$t('macro.title')" />
        </q-tabs>
        <MissionsCard v-if="conn.isSim && pane === 'missions'" no-title />
        <MacroCard v-else :no-title="conn.isSim" />
      </template>
    </div>
    <RemoteControl v-model="remote" />
    <!-- the robot, the wiring, the speed and the ways of driving: out of the way of the stick -->
    <q-dialog v-model="settingsOpen" position="right" full-height>
        <q-card class="drive-settings">
          <q-card-section class="row items-center no-wrap q-pb-none">
            <div class="text-h6">{{ $t('drive.settings') }}</div>
            <q-space />
            <q-btn v-close-popup flat round dense icon="close" :aria-label="$t('common.close')" />
          </q-card-section>
          <!-- all robots at once: each keeps its own setup, chosen by picking it above -->
          <q-card-section v-if="all" class="text-caption text-grey">{{ $t('fleet.allHint') }}</q-card-section>
          <q-card-section v-else class="q-gutter-sm">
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
            <!-- a motor mounted the other way round: flip it here without the wizard -->
            <div class="row items-center q-gutter-x-md">
              <template v-if="drive.isCar || train">
                <q-toggle :model-value="flipped('dirLeft')" :label="$t('drive.flipDrive')" @update:model-value="flipDrive" />
                <q-toggle v-if="drive.isCar" :model-value="flipped('dirSteer')" :label="$t('drive.flipSteer')" @update:model-value="flip(['dirSteer'])" />
              </template>
              <template v-else>
                <q-toggle :model-value="flipped('dirLeft')" :label="$t('drive.flipLeft')" @update:model-value="flip(['dirLeft'])" />
                <q-toggle :model-value="flipped('dirRight')" :label="$t('drive.flipRight')" @update:model-value="flip(['dirRight'])" />
                <q-btn flat dense no-caps icon="swap_horiz" :label="$t('drive.swapSides')" @click="swapSides" />
              </template>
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
            <q-toggle v-if="!train" v-model="drive.settings.invertTurn" :label="$t('drive.invertTurn')" />
            <div>
              <q-toggle v-model="drive.settings.smooth" :label="$t('drive.smooth')" />
              <div class="text-caption text-grey q-pl-xl">{{ $t('drive.smoothHint') }}</div>
            </div>
            <div v-if="conn.can('imu')">
              <q-toggle v-model="drive.settings.gyroStraight" :label="$t('drive.gyroStraight')" />
              <div class="text-caption text-grey q-pl-xl">
                {{ $t(drive.gyro.sign ? 'drive.gyroReady' : 'drive.gyroLearn') }}
                <q-icon v-if="drive.gyro.holding" name="my_location" color="primary" />
              </div>
            </div>
            <TrackColors v-if="drive.floorKind" />
            <div v-if="drive.isCar">
              <q-toggle v-model="drive.settings.carSideDrive" :label="$t('drive.carSideDrive')" />
              <div class="text-caption text-grey q-pl-xl">{{ $t('drive.carSideDriveHint') }}</div>
            </div>
          </q-card-section>

          <q-separator />

          <q-card-section class="q-gutter-xs">
            <div class="text-subtitle1">{{ $t('drive.inputs') }}</div>
            <q-toggle v-if="!$q.platform.is.mobile" v-model="drive1.settings.keyboard" :label="$t('drive.keyboard')" />
            <q-toggle v-model="drive1.settings.gamepad">
              {{ $t('drive.gamepad') }}
              <span class="text-caption text-grey">({{ gamepadName ? shortPad(gamepadName) : $t('drive.gamepadNotFound') }})</span>
            </q-toggle>
            <div v-if="drive1.settings.gamepad" class="row items-center no-wrap q-pl-xl q-gutter-x-sm">
              <span v-if="gamepadName" class="text-caption text-grey">{{ $t('drive.gamepadButtons', padButtons) }}</span>
              <q-btn flat dense no-caps icon="tune" :label="$t('pad.open')" class="no-shrink" @click="padMapOpen = true" />
            </div>
            <div v-if="drive1.settings.gamepad && dualsense.supported && (dualsense.state.connected || isDualSenseId(gamepadName ?? ''))" class="row items-center no-wrap q-pl-xl q-gutter-x-sm">
              <template v-if="dualsense.state.connected">
                <q-icon name="sports_esports" color="primary" />
                <span class="text-caption ellipsis">{{ $t('dualsense.on') }}<template v-if="dualsense.state.battery != null"> · {{ dualsense.state.battery }} %</template></span>
                <q-btn :aria-label="$t('legoRemote.disconnect')" flat dense round icon="link_off" @click="dualsense.disconnect()">
                  <q-tooltip>{{ $t('legoRemote.disconnect') }}</q-tooltip>
                </q-btn>
              </template>
              <q-btn v-else flat dense no-caps icon="lightbulb" :loading="dualsense.state.connecting" :label="$t('dualsense.connect')" class="no-shrink" @click="dualsense.connect()" />
            </div>
            <div v-if="drive1.settings.gamepad && dualsense.supported && (dualsense.state.connected || isDualSenseId(gamepadName ?? ''))" class="text-caption text-grey q-pl-xl">{{ $t('dualsense.hint') }}</div>
            <GamepadMapDialog v-model="padMapOpen" />
            <div v-if="legoRemote.supported && shown('lego')" class="q-pl-sm q-pt-xs">
              <div class="row items-center q-gutter-sm no-wrap">
                <q-icon name="settings_remote" size="sm" />
                <span>{{ $t('legoRemote.title') }}</span>
                <template v-if="legoRemote.state.connected">
                  <span class="text-caption text-grey ellipsis">{{ legoRemote.state.name }}<template v-if="legoRemote.state.battery != null"> · {{ legoRemote.state.battery }} %</template></span>
                  <q-btn :aria-label="$t('legoRemote.disconnect')" flat dense round icon="link_off" @click="legoRemote.disconnect()">
                    <q-tooltip>{{ $t('legoRemote.disconnect') }}</q-tooltip>
                  </q-btn>
                </template>
                <q-btn v-else outline dense no-caps no-wrap class="col-auto" icon="bluetooth" :loading="legoRemote.state.connecting" :label="$t('legoRemote.connect')" @click="legoRemote.connect()" />
              </div>
              <div v-if="legoRemote.state.error" class="text-caption text-negative">{{ legoRemote.state.error }}</div>
              <template v-if="legoRemote.state.connected">
                <q-btn-toggle v-model="legoRemote.settings.mode" class="q-mt-xs" dense unelevated toggle-color="primary" no-caps :options="[{ value: 'tank', label: $t('legoRemote.tank') }, { value: 'car', label: $t('legoRemote.car') }]" />
                <div class="text-caption text-grey">{{ $t(legoRemote.settings.mode === 'car' ? 'legoRemote.carHint' : 'legoRemote.tankHint') }}</div>
              </template>
              <div v-else class="text-caption text-grey">{{ $t('legoRemote.hint') }}</div>
            </div>
            <div v-if="shown('rcx')" class="q-pl-sm q-pt-xs">
              <div class="row items-center q-gutter-sm no-wrap">
                <q-icon name="settings_remote" size="sm" />
                <span>{{ $t('rcxRemote.title') }}</span>
                <q-btn v-if="rcxRemote.state.connected" :aria-label="$t('legoRemote.disconnect')" flat dense round icon="link_off" @click="rcxRemote.disconnect()">
                  <q-tooltip>{{ $t('legoRemote.disconnect') }}</q-tooltip>
                </q-btn>
              </div>
              <div v-if="!rcxRemote.state.connected" class="row q-gutter-sm q-mt-none q-pl-lg">
                <q-btn v-for="(T, kind) in rcxRemote.kinds" v-show="T" :key="kind" outline dense no-caps no-wrap icon="settings_remote" :loading="rcxRemote.state.connecting" :label="$t(kind === 'usb' ? 'connect.rcxUsbTower' : 'connect.rcxSerialTower')" @click="rcxRemote.connect(kind)" />
              </div>
              <div v-if="rcxRemote.state.error" class="text-caption text-negative">{{ rcxRemote.state.error }}</div>
              <div class="text-caption text-grey">{{ $t('rcxRemote.hint') }}</div>
            </div>
            <div v-if="shown('ir')">
              <q-toggle v-model="irRemote.settings.on" :label="$t('ir.remote')" />
              <div class="text-caption q-pl-xl" :class="irRemote.settings.on && irRemote.port < 0 ? 'text-negative' : 'text-grey'">
                {{ irRemote.settings.on && irRemote.port < 0 ? $t('ir.noSensor') : $t('ir.remoteHint') }}
              </div>
            </div>
            <TiltControllerRow v-if="shown('mario')" kind="mario" />
            <TiltControllerRow v-if="shown('microbit')" kind="microbit" />
            <div v-if="shown('tilt')">
              <q-toggle v-model="drive1.settings.tilt" :label="$t('drive.tiltToggle')" />
              <div v-if="drive1.settings.tilt" class="row items-center q-gutter-sm q-pl-lg">
                <q-btn dense flat icon="my_location" :label="$t('drive.calibrate')" @click="calibrateTilt" />
                <span class="text-caption">{{ $t('drive.sensitivity') }}</span>
                <q-slider v-model="drive1.settings.tiltSensitivity" :min="0.5" :max="3" :step="0.1" class="col" />
              </div>
            </div>
            <!-- the other remotes are added from a list: only what this browser can use -->
            <q-btn v-if="remotes.length" outline no-caps class="full-width q-mt-sm add-remote" icon="add" :label="$t('drive.addRemote')" @click="addRemoteOpen = true" />
          </q-card-section>
        </q-card>
    </q-dialog>
    <q-dialog v-model="addRemoteOpen" :position="$q.screen.lt.sm ? 'bottom' : 'standard'">
      <q-card class="add-remote-card">
        <q-card-section class="text-h6 q-pb-none">{{ $t('drive.addRemote') }}</q-card-section>
        <q-list class="q-py-sm">
          <q-item v-for="r in remotes" :key="r.id" v-close-popup clickable class="q-py-md" :disable="r.active" @click="togglePin(r.id)">
            <q-item-section avatar><q-icon :name="r.icon" size="md" :color="shown(r.id) ? 'primary' : undefined" /></q-item-section>
            <q-item-section>
              <q-item-label>{{ r.label }}</q-item-label>
              <q-item-label caption lines="2">{{ r.hint }}</q-item-label>
            </q-item-section>
            <q-item-section side><q-icon :name="shown(r.id) ? 'check' : 'add'" :color="shown(r.id) ? 'primary' : undefined" /></q-item-section>
          </q-item>
        </q-list>
      </q-card>
    </q-dialog>

  </div>
</template>

<script setup>
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { tr } from '@/i18n/index.js';
import { useWiringWizard } from '@/composables/useWiringWizard.js';
import { useDriveStore } from '../../stores/drive.js';
import { useRobot } from './useRobot.js';
import { useLegoRemoteStore } from '../../stores/legoRemote.js';
import { useIrRemoteStore } from '../../stores/irRemote.js';
import { useRcxRemoteStore } from '../../stores/rcxRemote.js';
import { useDualSenseStore } from '../../stores/dualsense.js';
import { isDualSenseId } from '../../lib/dualsense.js';
import { ROBOTS, robotsFor } from '../../lib/robots.js';
import { gamepadName, gamepadStandard, tiltAvailable, calibrateTilt } from '../../composables/useInputSources.js';
import { padMap, buttonName } from '../../lib/gamepadMap.js';
import GamepadMapDialog from '../../components/GamepadMapDialog.vue';
import Joystick from './Joystick.vue';
import { useVoice } from '@/composables/useVoice.js';
import MicButton from './MicButton.vue';
import MotorBar, { BAR_WIDTH } from './MotorBar.vue';
import TrackColors from './TrackColors.vue';
import { useRecorder } from './useRecorder.js';
import { useRouter } from 'vue-router';
import TwinSticks from './TwinSticks.vue';
import MecanumStick from './MecanumStick.vue';
import { useKidStore } from '@/stores/kid.js';
import SticksToggle from './SticksToggle.vue';
import MacroCard from './MacroCard.vue';
import ActionButton from './ActionButton.vue';
import RemoteControl from './RemoteControl.vue';
import SimField from '../../components/SimField.vue';
import MissionsCard from './MissionsCard.vue';
import TiltControllerRow from './TiltControllerRow.vue';
import NewDot from '../../components/NewDot.vue';
import { useNewsStore } from '../../stores/news.js';
import { driveSettingsRequest } from '../../lib/uiBus.js';
import { useTiltControllersStore } from '../../stores/tiltControllers.js';

// one robot of the Drive tab (DrivePanel): `all` — the stick drives every robot, this view shows robot 1
defineProps({ all: { type: Boolean, default: false } });
const $q = useQuasar();
const { slot, fleet, drive, conn, input, stop, horn } = useRobot();
// the inputs (keys, gamepad, tilt) are switched on for all robots: robot 1's settings
const drive1 = useDriveStore(1);
const legoRemote = useLegoRemoteStore();
const rcxRemote = useRcxRemoteStore();
const dualsense = useDualSenseStore();
const irRemote = useIrRemoteStore();
const tiltCtl = useTiltControllersStore();

const { locale, t } = useI18n();
const wizard = useWiringWizard();
const voice = useVoice();
const train = computed(() => !!drive.robot.train);
// the color under the DUPLO engine (LEGO color numbers), with the number to compare bricks
const recorder = useRecorder();
const router = useRouter();
function toggleRecord() {
  if (!recorder.recording.value) return recorder.start();
  const saved = recorder.stop((n) => t('record.name', { n }));
  if (!saved) return $q.notify({ message: t('record.empty') });
  $q.dialog({ title: t('record.savedTitle'), message: t('record.saved', { name: saved.name, n: saved.count }), cancel: { label: t('record.stay'), flat: true }, ok: { label: t('record.open'), color: 'primary' } })
    .onOk(() => router.push('/blocks'));
}
const robotOptions = computed(() => (locale.value, robotsFor(conn.brick.id).map((value) => ({ value, label: tr(ROBOTS[value].title) }))));
// room for the motor bars beside the stick (MotorBar: a fixed width, so the stick never moves):
// a tank has one on each side, a car or a train one; a car's steering bar is above, not beside
const BAR_SPACE = BAR_WIDTH + 8; // + the row's gutter
const sideBars = computed(() => (drive.isCar || train.value ? 1 : 2));
const joySize = computed(() => Math.min(300, $q.screen.width - 48 - sideBars.value * BAR_SPACE));
// a throttle pill (0.42 × size wide) and a steering pill (size wide) side by side
const twinSize = computed(() => Math.min(260, Math.round(($q.screen.width - 72 - sideBars.value * BAR_SPACE) / 1.42)));
const remote = ref(false);
const settingsOpen = ref(false);
// the tab under the simulator's field (missions or macros), kept for next time
const pane = ref(localStorage.getItem('webnxt.drivePane') === 'macros' ? 'macros' : 'missions');
watch(pane, (v) => localStorage.setItem('webnxt.drivePane', v));
const kid = useKidStore();
const news = useNewsStore();
function openSettings() {
  news.dismiss('remotes');
  settingsOpen.value = true;
}
// "What's new" → Show: open the settings (also when this view mounts after the request)
watch(driveSettingsRequest, (v) => v && !kid.on && ((driveSettingsRequest.value = false), openSettings()), { immediate: true });
// the turbo button gone while held (another tab, another robot): its pointerup never comes
onBeforeUnmount(() => (drive.turbo = false));
const btnSize = computed(() => ($q.screen.xs ? 'md' : 'lg'));
const portName = (p) => conn.brick.motorPorts[p] ?? '—';
const carDrivePorts = computed(() => [...new Set([drive.robot.left, drive.robot.right])].map(portName).join(' + '));
// a car shows its speed and steering instead of the left and right side
const barLabel = (side) => (locale.value, drive.isCar ? t(side === 'left' ? 'drive.carSpeed' : 'drive.carSteer') : side === 'left' ? 'L' : 'R');
// motor directions against the robot model: stored with the wizard's wiring, which overrides the model
const setWiring = (patch) => (drive.settings.wiring = { ...(drive.settings.wiring ?? {}), ...patch });
const flipped = (key) => drive.robot[key] !== ROBOTS[drive.settings.robot][key];
const flip = (keys) => setWiring(Object.fromEntries(keys.map((k) => [k, -drive.robot[k]])));
// a car's or train's drive motors turn together: both flip
const flipDrive = () => flip(['dirLeft', 'dirRight']);
function swapSides() {
  const r = drive.robot;
  setWiring({ left: r.right, right: r.left, dirLeft: r.dirRight, dirRight: r.dirLeft });
}
// what the buttons do, named as printed on the pad (PlayStation shapes or Xbox letters), after the user's mapping
const padButtons = computed(() => {
  const m = padMap(drive1.settings.gamepadMap);
  const n = (a) => buttonName(m[a], gamepadName.value, gamepadStandard.value);
  return { a: n('action'), b: n('actionLong'), x: n('horn'), y: n('stop'), gas: n('gas'), rev: n('reverse') };
});
const padMapOpen = ref(false);

// remotes beyond keys and gamepad: in the settings only when on, connected or added from the list
// ("Add a remote"); added ones are kept in robot 1's drive settings
const addRemoteOpen = ref(false);
const remotes = computed(() => (locale.value, [
  { id: 'lego', icon: 'settings_remote', label: t('legoRemote.title'), hint: t('legoRemote.hint'), ok: legoRemote.supported, active: legoRemote.state.connected || legoRemote.state.connecting },
  { id: 'rcx', icon: 'settings_remote', label: t('rcxRemote.title'), hint: t('rcxRemote.hint'), ok: rcxRemote.supported && !(conn.brick.id === 'rcx' && conn.connected), active: rcxRemote.state.connected || rcxRemote.state.connecting },
  { id: 'ir', icon: 'sensors', label: t('ir.remote'), hint: t('ir.remoteHint'), ok: irRemote.available && slot === 1, active: irRemote.settings.on },
  { id: 'mario', icon: 'emoji_people', label: t('tiltCtl.mario.title'), hint: t('tiltCtl.mario.hint'), ok: legoRemote.supported, active: tiltCtl.state.mario.connected || tiltCtl.state.mario.connecting },
  { id: 'microbit', icon: 'developer_board', label: t('tiltCtl.microbit.title'), hint: t('tiltCtl.microbit.hint'), ok: legoRemote.supported, active: tiltCtl.state.microbit.connected || tiltCtl.state.microbit.connecting },
  { id: 'tilt', icon: 'screen_rotation', label: t('drive.tiltToggle'), hint: t('drive.tiltHint'), ok: tiltAvailable, active: drive1.settings.tilt },
].filter((r) => r.ok)));
const pinned = computed(() => drive1.settings.remotes ?? []);
const shown = (id) => remotes.value.some((r) => r.id === id && (r.active || pinned.value.includes(id)));
function togglePin(id) {
  drive1.settings.remotes = pinned.value.includes(id) ? pinned.value.filter((x) => x !== id) : [...pinned.value, id];
  if (pinned.value.includes(id) && id === 'tilt') drive1.settings.tilt = true;
}
const shortPad = (id) => id.replace(/\s*\(.*\)\s*/g, ' ').trim().slice(0, 32);

// the bars beside the stick are as tall as the stick (two sticks: as tall as one of them)
// a car's or train's one speed bar goes where the throttle is: the right for swapped sticks
const throttleRight = computed(() => drive.isCar && drive.settings.sticksSwap);
const barLength = computed(() => Math.round((drive.settings.sticks === 'two' && !train.value ? twinSize.value : joySize.value) * 0.8));

</script>

<style scoped>
.stick-wrap {
  position: relative;
}
/* the microphone sits in the joystick's top-right corner, outside the circle */
.stick-mic {
  position: absolute;
  top: 0;
  right: -8px;
  z-index: 2;
}
.voice-hint {
  max-width: 420px;
}
.self-stretch-xs {
  min-width: 260px;
}
.drive-settings {
  width: min(440px, 100vw);
  max-width: none;
}
.rec-pulse {
  animation: rec-pulse 1.2s ease-in-out infinite;
}
@keyframes rec-pulse {
  50% {
    box-shadow: 0 0 0 6px rgba(255, 59, 92, 0.35);
  }
}
.pane-tabs {
  border-bottom: 1px solid var(--line);
}
</style>
