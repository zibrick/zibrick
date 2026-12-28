<template>
  <q-dialog v-model="model" maximized persistent transition-show="fade" transition-hide="fade" @show="onShow" @hide="onHide">
    <div class="remote" :class="[landscape ? 'landscape' : 'portrait', $q.dark.isActive ? 'bg-dark' : 'bg-grey-2']">
      <!-- top bar -->
      <div class="topbar row items-center no-wrap">
        <q-btn flat round icon="close" :aria-label="$t('common.close')" @click="model = false" />
        <q-chip v-if="conn.battery" dense :icon="conn.battery.icon" class="q-ml-xs">{{ conn.battery.short }}</q-chip>
        <q-chip v-if="drive.steering.calibrating" dense color="info" text-color="white" icon="sync">{{ $t('drive.calibrating') }}</q-chip>
        <q-chip v-if="drive.stuck" dense color="warning" text-color="dark" icon="block">{{ $t('drive.stuckShort') }}</q-chip>
        <q-chip v-if="!conn.connected" dense color="negative" text-color="white" icon="link_off">{{ $t('common.notConnected') }}</q-chip>
        <q-space />
        <SticksToggle v-if="!drive.robot.train" dense :swap-one="landscape" class="q-mr-sm" />
        <q-btn :aria-label="$t('drive.tilt')"
          v-if="tiltAvailable"
          flat
          round
          :color="drive.settings.tilt ? 'primary' : undefined"
          icon="screen_rotation"
          @click="toggleTilt"
        >
          <q-tooltip>{{ $t('drive.tilt') }}</q-tooltip>
        </q-btn>
        <q-btn :aria-label="$t('drive.calibrate')" v-if="drive.settings.tilt" flat round icon="my_location" @click="calibrate" />
        <q-btn v-if="!kid.on" :aria-label="$t('drive.maxSpeed')" flat round icon="speed">
          <q-menu anchor="bottom right" self="top right">
            <div class="q-pa-md" style="width: 240px">
              <div>{{ $t('drive.maxSpeedValue', { v: drive.settings.maxSpeed }) }}</div>
              <q-slider v-model="drive.settings.maxSpeed" :min="10" :max="100" :step="5" />
            </div>
          </q-menu>
        </q-btn>
      </div>

      <!-- a phone held upright (the browser couldn't turn the remote itself): sideways it's bigger -->
      <div v-if="rotateHint && !landscape" class="rotate-hint row items-center no-wrap q-gutter-sm q-mx-md" role="status" @click="rotateHint = false">
        <q-icon name="screen_rotation" size="32px" class="rotate-icon" />
        <span>{{ $t('remote.rotate') }}</span>
      </div>

      <!-- two sticks, landscape: like a gamepad, the sticks at the edges and the buttons between -->
      <div v-if="twin && landscape" class="body twin-body">
        <TwinSticks split :size="twinSize">
          <div class="buttons-area">
            <SimField v-if="conn.isSim && $q.screen.height >= 560" class="sim" :robot="slot" />
            <div class="motor-readout text-caption text-grey">{{ readout }}</div>
            <ActionButton color="primary" round :size="btnSize" icon="bolt" />
            <div class="row q-gutter-md justify-center">
              <q-btn :aria-label="$t('common.stop')" round :size="smallBtn" color="negative" icon="stop" @click="stop()" />
              <q-btn :aria-label="$t('drive.horn')" v-if="conn.can('tone|sounds')" round :size="smallBtn" outline icon="campaign" :disable="!conn.connected" @click="horn" />
              <MicButton :size="smallBtn" />
            </div>
            <div v-if="voice.listening.value" class="text-caption text-center">{{ voice.heard.value || $t('drive.voiceListening') }}</div>
          </div>
        </TwinSticks>
      </div>

      <div v-else class="body" :class="{ swap: landscape && drive.settings.sticksSwap }">
        <div class="stick-area">
          <TwinSticks v-if="twin" :size="twinSize" />
          <MecanumStick v-else-if="drive.isMecanum" :size="stickSize" />
          <Joystick v-else :axis="drive.robot.train ? 'y' : 'both'" :deadzone="drive.settings.deadzone" :size="stickSize" @move="(x, y) => input('joystick', x, y)" />
          <div v-if="drive.settings.tilt" class="text-caption text-grey q-mt-sm text-center">
            {{ $t('drive.tiltHint') }}
          </div>
        </div>

        <div class="buttons-area">
          <!-- the field only fits on tall screens; on phones the buttons matter more -->
          <SimField v-if="conn.isSim && landscape && $q.screen.height >= 560" class="sim" :robot="slot" />
          <div class="motor-readout text-caption text-grey">{{ readout }}</div>
          <ActionButton color="primary" round :size="btnSize" icon="bolt" />
          <div class="row q-gutter-md justify-center">
            <q-btn :aria-label="$t('common.stop')" round :size="smallBtn" color="negative" icon="stop" @click="stop()" />
            <q-btn :aria-label="$t('drive.horn')" v-if="conn.can('tone|sounds')" round :size="smallBtn" outline icon="campaign" :disable="!conn.connected" @click="horn" />
            <MicButton :size="smallBtn" />
          </div>
          <div v-if="voice.listening.value" class="text-caption text-center">{{ voice.heard.value || $t('drive.voiceListening') }}</div>
        </div>
      </div>
    </div>
  </q-dialog>
</template>

<script setup>
import { useKidStore } from '@/stores/kid.js';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useQuasar } from 'quasar';
import { useRobot } from './useRobot.js';
import { tiltAvailable, calibrateTilt } from '../../composables/useInputSources.js';
import Joystick from './Joystick.vue';
import TwinSticks from './TwinSticks.vue';
import MecanumStick from './MecanumStick.vue';
import SticksToggle from './SticksToggle.vue';
import ActionButton from './ActionButton.vue';
import SimField from '../../components/SimField.vue';
import MicButton from './MicButton.vue';
import { useVoice } from '../../composables/useVoice.js';
import { haptic } from '@/lib/haptics.js';

const model = defineModel({ type: Boolean });
const $q = useQuasar();
const { slot, drive, conn, input, stop, horn: sound } = useRobot();
const voice = useVoice();

const landscape = computed(() => $q.screen.width > $q.screen.height);
// joystick takes most of the short side
const stickSize = computed(() => {
  const w = $q.screen.width;
  const h = $q.screen.height - 56;
  const s = landscape.value ? Math.min(h - 24, w * 0.5) : Math.min(w - 32, h * 0.55);
  return Math.max(180, Math.round(s));
});
const twin = computed(() => drive.settings.sticks === 'two' && !drive.robot.train);
// two sticks: in landscape each takes about a third of the width; in portrait they share a row
const twinSize = computed(() => {
  const w = $q.screen.width;
  const h = $q.screen.height - 56;
  const s = landscape.value ? Math.min(h - 48, w * 0.32) : Math.min((w - 72) / 1.42, h * 0.45);
  return Math.max(140, Math.round(s));
});
const { t } = useI18n();
const readout = computed(() =>
  drive.isCar
    ? `${t('drive.carSpeed')} ${drive.out.left} · ${t('drive.carSteer')} ${drive.out.right}`
    : `L ${drive.out.left} · R ${drive.out.right}`,
);
const btnSize = computed(() => (Math.min($q.screen.width, $q.screen.height) < 420 ? '28px' : '34px'));
const smallBtn = computed(() => (Math.min($q.screen.width, $q.screen.height) < 420 ? '18px' : '22px'));

function horn() {
  haptic('press');
  sound();
}

function toggleTilt() {
  drive.settings.tilt = !drive.settings.tilt;
}

function calibrate() {
  calibrateTilt().catch(() => {});
  haptic('press');
}

const kid = useKidStore();
const rotateHint = ref(false);
let rotateTimer = null;
async function onShow() {
  // phones: go fullscreen and prefer landscape like a game controller
  if ($q.platform.is.mobile) {
    rotateHint.value = true;
    clearTimeout(rotateTimer);
    rotateTimer = setTimeout(() => (rotateHint.value = false), 8000);
    try {
      await $q.fullscreen.request();
      await screen.orientation?.lock?.('landscape');
    } catch {
      /* not supported (iOS, desktop) — fine */
    }
  }
}

function onHide() {
  clearTimeout(rotateTimer);
  rotateHint.value = false;
  input('joystick', 0, 0);
  input('twinStick', 0, 0);
  try {
    screen.orientation?.unlock?.();
  } catch {}
  if ($q.fullscreen.isActive) $q.fullscreen.exit().catch(() => {});
}
</script>

<style scoped>
.rotate-hint {
  padding: 8px 12px;
  border: 1px solid var(--q-primary);
  color: var(--q-primary);
  cursor: pointer;
}
.rotate-icon {
  animation: rotate-hint 1.6s ease-in-out infinite;
}
@keyframes rotate-hint {
  0%,
  30% {
    transform: rotate(0deg);
  }
  60%,
  100% {
    transform: rotate(-90deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .rotate-icon {
    animation: none;
  }
}
.remote {
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  /* cutout / gesture bar insets, but at least 12px: on phones with strongly rounded
     corners (e.g. Pixel) the insets don't cover the corners themselves */
  padding: max(var(--safe-top), 12px) max(var(--safe-right), 12px) max(var(--safe-bottom), 12px) max(var(--safe-left), 12px);
  user-select: none;
  -webkit-user-select: none;
  touch-action: none;
}
.topbar {
  height: 56px;
  flex: none;
  padding: 0 12px; /* keep corner buttons clear of the rounded corners */
}
.body {
  flex: 1;
  display: flex;
  min-height: 0;
}
.landscape .body {
  flex-direction: row;
}
/* the stick on the right, the buttons on the left */
.landscape .body.swap {
  flex-direction: row-reverse;
}
.portrait .body {
  flex-direction: column;
}
.stick-area {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
.buttons-area {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 20px;
  padding: 12px 24px;
  overflow: hidden;
}
.landscape .buttons-area {
  width: 40%;
  max-width: 420px;
}
.portrait .buttons-area {
  padding-bottom: 32px;
}
.sim {
  width: 100%;
}
/* two sticks in landscape: the buttons take what is left between them */
.twin-body .buttons-area {
  width: auto;
  flex: 1;
  min-width: 0;
}
</style>
