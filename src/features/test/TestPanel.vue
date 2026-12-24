<template>
  <!-- Laid out like the brick itself: motor ports on top, sensor ports at the bottom -->
  <div class="test-panel">
    <ConnectPrompt v-if="!conn.connected" class="q-mb-md" />

    <!-- motor ports (A, B, C… as the brick model has them) -->
    <div v-if="conn.can('motors')" class="row q-col-gutter-sm">
      <div v-for="(m, i) in motors.motors" :key="m.name" :class="motors.motors.length <= 3 ? 'col-4' : 'col-6 col-sm-3'">
        <q-card flat bordered class="full-height">
          <q-card-section :class="$q.screen.xs ? 'q-pa-sm' : 'q-pb-sm'">
            <div class="row items-center no-wrap">
              <div class="port-badge">{{ m.name }}</div>
              <div class="q-ml-sm" style="min-width: 0">
                <div class="text-weight-medium" :class="$q.screen.xs ? 'text-body2' : 'text-subtitle1'">{{ motorRole(i).emoji }} {{ motorRole(i).title }}</div>
                <div v-if="!$q.screen.xs" class="text-caption text-grey">{{ $t('test.motor') }}</div>
              </div>
              <q-space />
              <q-icon v-if="moved[i]" name="check_circle" color="positive" size="md">
                <q-tooltip>{{ $t('test.motorOk') }}</q-tooltip>
              </q-icon>
            </div>
          </q-card-section>
          <q-card-section class="q-pt-none" :class="{ 'q-px-sm q-pb-sm': $q.screen.xs }">
            <div class="row items-center no-wrap q-gutter-xs">
              <q-btn
                v-for="dir in [-1, 1]"
                :key="dir"
                unelevated
                color="primary"
                :size="$q.screen.xs ? 'md' : 'lg'"
                class="col hold-btn"
                :icon="dir < 0 ? 'rotate_left' : 'rotate_right'"
                :disable="!conn.connected"
                :aria-label="dir < 0 ? $t('test.back') : $t('test.forward')"
                @pointerdown.prevent="hold(i, dir)"
                @pointerup="release(i)"
                @pointerleave="release(i)"
                @pointercancel="release(i)"
                @contextmenu.prevent
              />
            </div>
            <div v-if="conn.can('tacho')" class="row items-baseline q-mt-sm">
              <div :class="$q.screen.xs ? 'text-h6' : 'text-h5'">{{ m.state ? m.state.rotationCount : '—' }}°</div>
              <q-space />
              <q-btn :aria-label="$t('motors.resetTacho')" flat dense round icon="restart_alt" :disable="!conn.connected" @click="motors.resetTacho(i)">
                <q-tooltip>{{ $t('motors.resetTacho') }}</q-tooltip>
              </q-btn>
            </div>
          </q-card-section>
        </q-card>
      </div>
    </div>
    <div v-if="conn.can('motors')" class="text-caption text-grey q-mt-xs">{{ $t('test.holdHint') }}</div>

    <!-- the brick: battery, beep, wiring wizard -->
    <q-card flat bordered class="q-my-sm">
      <q-card-section class="row items-center no-wrap" :class="$q.screen.xs ? 'q-gutter-xs' : 'q-gutter-md'">
        <q-icon v-if="!$q.screen.xs" name="smart_toy" size="lg" color="primary" />
        <div style="min-width: 0">
          <div class="text-subtitle1">{{ conn.device?.name ?? tr(conn.brick.title) }}</div>
          <div class="text-caption text-grey">
            <template v-if="!conn.connected">{{ $t('common.notConnected') }}</template>
            <template v-else-if="conn.can('battery|batteryPct')">{{ $t('brick.battery') }} <span class="no-wrap">{{ conn.battery?.short ?? '—' }}</span></template>
            <span v-if="lowBattery" class="text-negative text-weight-bold"> · {{ $t('test.lowBattery') }}</span>
          </div>
        </div>
        <q-space />
        <q-btn v-if="conn.can('tone|sounds')" outline no-caps no-wrap icon="volume_up" :round="$q.screen.xs" :label="$q.screen.xs ? undefined : $t('test.beep')" :aria-label="$t('test.beep')" :disable="!conn.connected" @click="beep">
          <q-tooltip v-if="$q.screen.xs">{{ $t('test.beep') }}</q-tooltip>
        </q-btn>
        <q-btn flat no-caps icon="cable" :round="$q.screen.xs" :label="$q.screen.xs ? undefined : $t('wiring.open')" :aria-label="$t('wiring.open')" @click="wizard.show()">
          <q-tooltip v-if="$q.screen.xs">{{ $t('wiring.open') }}</q-tooltip>
        </q-btn>
        <q-btn flat no-caps icon="restart_alt" :round="$q.screen.xs" :label="$q.screen.xs ? undefined : $t('test.again')" :aria-label="$t('test.again')" @click="resetAll">
          <q-tooltip v-if="$q.screen.xs">{{ $t('test.again') }}</q-tooltip>
        </q-btn>
      </q-card-section>
    </q-card>

    <!-- the hub's own tilt sensor -->
    <TiltHorizon v-if="conn.connected && conn.can('imu')" class="q-mb-sm" />

    <!-- sensor ports -->
    <div v-if="conn.can('sensors')" class="row q-col-gutter-sm">
      <div v-for="p in sensors.settings.ports.length" :key="p" class="col-6 col-md-3">
        <q-card flat bordered class="full-height" :class="{ ok: checks[p - 1] }">
          <q-card-section :class="{ 'q-pa-sm': $q.screen.xs }">
            <div class="row items-center no-wrap">
              <div class="port-badge">{{ portName(conn.brick, p - 1) }}</div>
              <div class="q-ml-sm ellipsis" :class="{ 'text-body2': $q.screen.xs }" :title="sensorName(p - 1)">{{ sensorName(p - 1) }}</div>
              <q-space />
              <q-icon :name="checks[p - 1] ? 'check_circle' : 'radio_button_unchecked'" :color="checks[p - 1] ? 'positive' : 'grey'" :size="$q.screen.xs ? 'sm' : 'md'" class="q-ml-xs" />
            </div>
            <div class="q-my-sm value" :class="valueSize(sensors.values[p - 1]?.display)">{{ sensors.values[p - 1]?.display ?? '—' }}</div>
            <div class="text-caption">{{ checks[p - 1] ? $t('test.sensorOk') : instruction(p - 1) }}</div>
          </q-card-section>
        </q-card>
      </div>
    </div>
    <div v-if="conn.can('sensors')" class="text-caption text-grey q-mt-sm">{{ $t('test.sensorsHint') }}</div>
  </div>
</template>

<script setup>
import ConnectPrompt from '@/components/ConnectPrompt.vue';
import TiltHorizon from '@/components/TiltHorizon.vue';
import { reactive, computed, watch, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import { useQuasar } from 'quasar';
import { useConnectionStore } from '@/stores/connection.js';
import { beep as beepOnce } from '@/lib/robots.js';
import { tr } from '@/i18n/index.js';
import { portName } from '@/lib/bricks/index.js';
import { useMotorsStore } from '@/stores/motors.js';
import { useSensorsStore } from '@/stores/sensors.js';
import { useDriveStore } from '@/stores/drive.js';
import { useWhileMounted } from '@/composables/useWhileMounted.js';
import { useWiringWizard } from '@/composables/useWiringWizard.js';
import { useSensorChecks } from '@/composables/useSensorChecks.js';

const { t, locale } = useI18n();
const $q = useQuasar();
const conn = useConnectionStore();
const motors = useMotorsStore();
const sensors = useSensorsStore();
const drive = useDriveStore();
const wizard = useWiringWizard();
const { checks, reset, sensorName: nameRaw, instruction: instrRaw } = useSensorChecks();
// short names (no parentheses) so they fit the small cards
const sensorName = (p) => (locale.value, nameRaw(p).replace(/\s*\(.*\)$/, ''));
const instruction = (p) => (locale.value, instrRaw(p));

useWhileMounted(() => motors.watch());
useWhileMounted(() => sensors.watch());

const lowBattery = computed(() => !!conn.battery?.low);

// what each motor port is in the current robot (model or wizard wiring)
function motorRole(port) {
  locale.value;
  const r = drive.robot;
  if (port === r.steerMotor) return { emoji: '🛞', title: t('wiring.steering') };
  if (r.steerMotor != null && (port === r.left || port === r.right)) return { emoji: '🚗', title: t('wiring.driveMotor') };
  if (port === r.left) return { emoji: '⬅️', title: t('wiring.leftWheel') };
  if (port === r.right) return { emoji: '➡️', title: t('wiring.rightWheel') };
  if (port === r.actionMotor) return { emoji: '🔧', title: t('wiring.attachment') };
  return { emoji: '', title: t('wiring.empty') };
}

// ---- hold to run: the motor turns while the button is pressed ----
const moved = reactive([]);
const start = [];
const holding = [];
let release_ = null;

function hold(i, dir) {
  if (holding[i]) return;
  holding[i] = true;
  start[i] = motors.motors[i].state?.rotationCount ?? null;
  release_ ??= drive.lock(t('tabs.test')); // manual driving paused while testing
  motors.setPower(i, 50 * dir);
}
function release(i) {
  if (!holding[i]) return;
  holding[i] = false;
  motors.setPower(i, 0);
  if (!holding.some(Boolean)) {
    release_?.();
    release_ = null;
  }
}
// a tick once the tachometer shows the motor really turned
watch(
  () => motors.motors.map((m) => m.state?.rotationCount),
  (counts) =>
    counts.forEach((c, i) => {
      if (holding[i] && start[i] != null && c != null && Math.abs(c - start[i]) > 20) moved[i] = true;
    }),
);
onBeforeUnmount(() => motors.motors.forEach((m, i) => release(i)));

function beep() {
  conn.run((n) => beepOnce(n));
}
function resetAll() {
  moved.splice(0);
  reset();
}

// the big reading shrinks for long words on a phone (two cards in a row)
function valueSize(text) {
  const n = String(text ?? '—').length;
  if (!$q.screen.xs) return n > 10 ? 'text-h5' : 'text-h4';
  return n > 7 ? 'text-h6' : n > 5 ? 'text-h5' : 'text-h4';
}
</script>

<style scoped>
.port-badge {
  min-width: 32px;
  height: 32px;
  border-radius: 6px;
  background: #424242;
  color: #fff;
  font-weight: bold;
  display: flex;
  align-items: center;
  justify-content: center;
}
.hold-btn {
  min-width: 0;
  padding-left: 0;
  padding-right: 0;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}
.value {
  /* a long word ("atleista", "отпущено") gets a smaller font, never a break inside the word */
  overflow-wrap: normal;
  word-break: normal;
}
.ok {
  border-color: var(--q-positive);
}
</style>
