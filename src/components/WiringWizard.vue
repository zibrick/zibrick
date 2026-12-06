<template>
  <q-dialog v-model="open" :maximized="$q.screen.lt.sm" @show="onShow" @hide="onHide">
    <q-card style="width: 760px; max-width: 100vw" :class="{ 'safe-area-dialog': $q.screen.lt.sm }">
      <q-bar class="bg-transparent q-pt-sm">
        <div class="text-h6">{{ $t('wiring.title') }}</div>
        <q-space />
        <q-btn :aria-label="$t('common.close')" v-close-popup dense flat round icon="close" />
      </q-bar>

      <q-stepper v-model="step" flat animated header-nav :vertical="$q.screen.xs" active-color="primary" done-color="positive">
        <!-- 1. diagram -->
        <q-step v-if="steps.includes(1)" :name="1" :title="$t('wiring.stepDiagram')" icon="cable" :done="step > 1">
          <p>{{ $t('wiring.diagramIntro', { kit: kitTitle }) }}</p>
          <BrickDiagram :motors="motorLabels" :sensors="sensorLabels" />
          <ul class="q-mt-md">
            <li>{{ $t('wiring.tipCable') }}</li>
            <li>{{ $t('wiring.tipMotors') }}</li>
            <li>{{ $t('wiring.tipSensors') }}</li>
          </ul>
          <q-stepper-navigation>
            <q-btn v-if="next(1)" color="primary" :label="$t('wiring.next')" @click="step = next(1)" />
            <q-btn v-else v-close-popup color="primary" :label="$t('wiring.done')" />
          </q-stepper-navigation>
        </q-step>

        <!-- 2. motors -->
        <q-step v-if="steps.includes(2)" :name="2" :title="$t('wiring.stepMotors')" icon="settings" :done="wiringReady">
          <q-banner v-if="!conn.connected" rounded class="bg-grey-3 text-dark q-mb-md">{{ $t('wiring.connectFirst') }}</q-banner>
          <p>{{ $t('wiring.motorsIntro') }}</p>
          <div v-for="(m, i) in motorTests" :key="i" class="row items-center q-gutter-sm q-mb-md">
            <q-btn
              unelevated
              color="primary"
              no-caps
              icon="rotate_right"
              :label="$t('wiring.spin', { port: conn.brick.motorPorts[i] })"
              :loading="spinning === i"
              :disable="!conn.connected || spinning != null"
              @click="spin(i)"
            />
            <!-- a car: drive motors turn together, one motor steers -->
            <template v-if="m.spun && !m.role && drive.isCar">
              <span>{{ $t('wiring.whatMoved') }}</span>
              <q-btn outline no-caps :label="'🚗 ' + $t('wiring.driveMotor')" @click="m.role = 'drive'" />
              <q-btn outline no-caps :label="'🛞 ' + $t('wiring.steering')" @click="m.role = 'steer'" />
              <q-btn flat no-caps :label="$t('wiring.nothing')" @click="setRole(m, 'none')" />
            </template>
            <template v-else-if="m.role === 'steer' && !m.dir">
              <span>{{ $t('wiring.whichSteer') }}</span>
              <q-btn outline no-caps :label="'⬅️ ' + $t('wiring.steerLeft')" @click="m.dir = -1" />
              <q-btn outline no-caps :label="$t('wiring.steerRight') + ' ➡️'" @click="m.dir = 1" />
            </template>
            <template v-else-if="m.spun && !m.role">
              <span>{{ $t('wiring.whatMoved') }}</span>
              <q-btn outline no-caps :label="'⬅️ ' + $t('wiring.leftWheel')" @click="m.role = 'left'" />
              <q-btn outline no-caps :label="$t('wiring.rightWheel') + ' ➡️'" @click="m.role = 'right'" />
              <q-btn v-if="drive.robot.actionMotor != null" outline no-caps :label="'🔧 ' + $t('wiring.attachment')" @click="setRole(m, 'action')" />
              <q-btn flat no-caps :label="$t('wiring.nothing')" @click="setRole(m, 'none')" />
            </template>
            <template v-else-if="(m.role === 'left' || m.role === 'right' || m.role === 'drive') && !m.dir">
              <span>{{ $t('wiring.whichWay') }}</span>
              <q-btn outline no-caps :label="'⬆️ ' + $t('wiring.forward')" @click="m.dir = 1" />
              <q-btn outline no-caps :label="'⬇️ ' + $t('wiring.backward')" @click="m.dir = -1" />
            </template>
            <template v-else-if="m.role">
              <q-chip :icon="m.role === 'none' ? 'block' : 'check_circle'" :color="m.role === 'none' ? 'grey-7' : 'positive'" text-color="white">
                {{ roleText(m) }}
              </q-chip>
              <q-btn flat dense no-caps icon="undo" :label="$t('wiring.redo')" @click="Object.assign(m, { role: null, dir: null, spun: false })" />
            </template>
          </div>
          <q-banner v-if="wiringReady" rounded class="bg-positive text-white">{{ $t('wiring.motorsSaved') }}</q-banner>
          <q-banner v-else-if="duplicate" rounded class="bg-negative text-white">{{ $t('wiring.duplicate') }}</q-banner>
          <q-stepper-navigation>
            <q-btn v-if="next(2)" color="primary" :label="$t('wiring.next')" @click="step = next(2)" />
            <q-btn v-else v-close-popup color="primary" :label="$t('wiring.done')" />
            <q-btn v-if="prev(2)" flat :label="$t('wiring.back')" class="q-ml-sm" @click="step = prev(2)" />
          </q-stepper-navigation>
        </q-step>

        <!-- 3. sensors -->
        <q-step v-if="steps.includes(3)" :name="3" :title="$t('wiring.stepSensors')" icon="sensors">
          <q-banner v-if="!conn.connected" rounded class="bg-grey-3 text-dark q-mb-md">{{ $t('wiring.connectFirst') }}</q-banner>
          <p>{{ $t('wiring.sensorsIntro') }}</p>
          <q-list bordered separator class="rounded-borders">
            <q-item v-for="p in sensors.settings.ports.length" :key="p">
              <q-item-section avatar>
                <q-icon :name="checks[p - 1] ? 'check_circle' : 'radio_button_unchecked'" :color="checks[p - 1] ? 'positive' : 'grey'" size="md" />
              </q-item-section>
              <q-item-section>
                <q-item-label>{{ $t('sensors.port', { p: portName(conn.brick, p - 1) }) }}: {{ sensorName(p - 1) }}</q-item-label>
                <q-item-label caption>{{ instruction(p - 1) }}</q-item-label>
              </q-item-section>
              <q-item-section side class="text-h6">{{ sensors.values[p - 1]?.display ?? '—' }}</q-item-section>
            </q-item>
          </q-list>

          <div v-if="conn.can('i2cDetect')" class="row items-center q-gutter-sm q-mt-md">
            <q-btn outline no-caps icon="search" :label="$t('wiring.findUltrasonic')" :loading="scanning" :disable="!conn.connected" @click="scanUltrasonic" />
            <span v-if="scanResult === -1">{{ $t('wiring.usNotFound') }}</span>
            <template v-else-if="scanResult != null">
              <span>{{ $t('wiring.usFound', { p: scanResult + 1 }) }}</span>
              <q-btn v-if="sensors.settings.ports[scanResult] !== 'ultrasonic'" dense color="primary" no-caps :label="$t('wiring.usUse', { p: scanResult + 1 })" @click="useUltrasonicPort(scanResult)" />
            </template>
          </div>

          <q-stepper-navigation>
            <q-btn v-close-popup color="primary" :label="$t('wiring.done')" />
            <q-btn v-if="prev(3)" flat :label="$t('wiring.back')" class="q-ml-sm" @click="step = prev(3)" />
          </q-stepper-navigation>
        </q-step>
      </q-stepper>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref, reactive, computed, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { tr } from '@/i18n/index.js';
import { portName } from '@/lib/bricks/index.js';
import { useWiringWizard } from '@/composables/useWiringWizard.js';
import { useConnectionStore } from '@/stores/connection.js';
import { useDriveStore } from '@/stores/drive.js';
import { useSensorsStore } from '@/stores/sensors.js';
import { useKitStore } from '@/stores/kit.js';
import BrickDiagram from './BrickDiagram.vue';
import { useSensorChecks } from '@/composables/useSensorChecks.js';

const { open } = useWiringWizard();
const { t, locale } = useI18n();
const conn = useConnectionStore();
const drive = useDriveStore();
const sensors = useSensorsStore();
const kit = useKitStore();
const step = ref(1);
// 1 diagram (models that have a picture), 2 motor test, 3 sensor check — only what the model has
const steps = computed(() =>
  [conn.brick.diagram && 1, conn.can('motors') && 2, conn.can('sensors') && 3].filter(Boolean),
);
const next = (s) => steps.value[steps.value.indexOf(s) + 1];
const prev = (s) => steps.value[steps.value.indexOf(s) - 1];

const kitTitle = computed(() => (locale.value, tr(kit.kit.title)));

// ---- diagram labels (colors keep white text >= 4.5:1) ----
const SENSOR_LOOK = {
  touch: { emoji: '👆', color: '#5254c4' },
  touchCount: { emoji: '👆', color: '#5254c4' },
  soundDb: { emoji: '🎤', color: '#b03fb0' },
  soundDba: { emoji: '🎤', color: '#b03fb0' },
  lightActive: { emoji: '💡', color: '#8f6d00' },
  lightAmbient: { emoji: '💡', color: '#8f6d00' },
  ultrasonic: { emoji: '📏', color: '#1f7fa6' },
  colorFull: { emoji: '🎨', color: '#b35900' },
};
const sensorLabels = computed(() =>
  (locale.value,
  [0, 1, 2, 3].map((p) => {
    const id = kit.kit.sensors?.[p] ?? sensors.settings.ports[p];
    const look = SENSOR_LOOK[id] ?? { emoji: '—', color: '#616161' };
    return { ...look, title: id === 'none' ? t('wiring.empty') : shortName(id) };
  })),
);
const shortName = (id) => tr(sensors.label(id)).replace(/\s*\(.*\)$/, '');

const motorLabels = computed(() => {
  locale.value;
  const r = drive.robot;
  return [0, 1, 2].map((port) => {
    if (port === r.left) return { emoji: '⬅️', title: t('wiring.leftWheel'), hint: t('wiring.motor'), color: '#2b6fd8' };
    if (port === r.right) return { emoji: '➡️', title: t('wiring.rightWheel'), hint: t('wiring.motor'), color: '#338733' };
    if (port === r.actionMotor) return { emoji: '🔧', title: t('wiring.attachment'), hint: t('wiring.attachmentHint'), color: '#b35900' };
    return { emoji: '—', title: t('wiring.empty'), hint: '', color: '#616161' };
  });
});

// ---- motor test: spin each port, the user says what moved ----
const motorTests = reactive([]);
watch(
  () => conn.brick.motorPorts.length,
  (n) => motorTests.splice(0, motorTests.length, ...Array.from({ length: n }, () => ({ spun: false, role: null, dir: null }))),
  { immediate: true },
);
const spinning = ref(null);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function spin(port) {
  spinning.value = port;
  const release = drive.lock(t('wiring.title'));
  try {
    await conn.run(async (n) => {
      await n.setMotor(port, drive.isCar ? 40 : 60); // gently: a steering motor runs into its end stop
      await sleep(800);
      await n.setMotor(port, 0);
    });
    Object.assign(motorTests[port], { spun: true, role: null, dir: null });
  } finally {
    release();
    spinning.value = null;
  }
}
function setRole(m, role) {
  m.role = role;
  m.dir = role === 'action' || role === 'none' ? 1 : null;
}
const roleText = (m) =>
  ({
    left: t('wiring.leftWheel') + (m.dir === -1 ? ` (${t('wiring.reversed')})` : ''),
    right: t('wiring.rightWheel') + (m.dir === -1 ? ` (${t('wiring.reversed')})` : ''),
    action: t('wiring.attachment'),
    none: t('wiring.nothing'),
    drive: t('wiring.driveMotor') + (m.dir === -1 ? ` (${t('wiring.reversed')})` : ''),
    steer: t('wiring.steering') + (m.dir === -1 ? ` (${t('wiring.reversed')})` : ''),
  })[m.role];

const duplicate = computed(() => ['left', 'right', 'steer'].some((r) => motorTests.filter((m) => m.role === r).length > 1));
// a car: one or two drive motors and the steering motor, each with its direction
const carWiring = computed(() => {
  const d = motorTests.map((m, p) => (m.role === 'drive' && m.dir ? p : -1)).filter((p) => p >= 0);
  const s = motorTests.findIndex((m) => m.role === 'steer' && m.dir);
  if (!d.length || s < 0 || duplicate.value) return null;
  const [l, r = d[0]] = d;
  return { left: l, right: r, dirLeft: motorTests[l].dir, dirRight: motorTests[r].dir, steerMotor: s, dirSteer: motorTests[s].dir, actionMotor: null };
});
const wiringReady = computed(() => {
  if (drive.isCar) return !!carWiring.value;
  const l = motorTests.findIndex((m) => m.role === 'left' && m.dir);
  const r = motorTests.findIndex((m) => m.role === 'right' && m.dir);
  return l >= 0 && r >= 0 && !duplicate.value;
});
// save as soon as both wheels are known: driving and block programs use it right away
watch(wiringReady, (ready) => {
  if (!ready) return;
  if (drive.isCar) return; // saved below
  const l = motorTests.findIndex((m) => m.role === 'left');
  const r = motorTests.findIndex((m) => m.role === 'right');
  const a = motorTests.findIndex((m) => m.role === 'action');
  drive.settings.wiring = {
    left: l,
    right: r,
    actionMotor: drive.robot.actionMotor == null ? null : a >= 0 ? a : motorTests.findIndex((m, p) => p !== l && p !== r),
    dirLeft: motorTests[l].dir,
    dirRight: motorTests[r].dir,
  };
});

// a car: save whenever the answers make a complete wiring (a second drive motor may come later)
watch(carWiring, (w) => {
  if (w && drive.isCar) drive.settings.wiring = w;
});

// ---- sensor check: live values, a tick when the sensor reacts ----
const { checks, reset: resetChecks, sensorName: sensorNameRaw, instruction: instructionRaw } = useSensorChecks();
let unwatch = null;
const sensorName = (p) => (locale.value, sensorNameRaw(p));
const instruction = (p) => (locale.value, instructionRaw(p));

// ---- ultrasonic auto-detection over I2C ----
const scanning = ref(false);
const scanResult = ref(null); // port index, -1 = not found
async function scanUltrasonic() {
  scanning.value = true;
  try {
    const found = await conn.run(async (n) => {
      for (let p = 0; p < sensors.settings.ports.length; p++) if (await n.detectI2c(p)) return p;
      return -1;
    });
    scanResult.value = found ?? -1;
  } finally {
    // detection switched every port to I2C mode: restore the configured drivers
    for (let p = 0; p < sensors.settings.ports.length; p++) await sensors.configure(p).catch(() => {});
    scanning.value = false;
  }
}
async function useUltrasonicPort(p) {
  const old = sensors.settings.ports.indexOf('ultrasonic');
  if (old >= 0) await sensors.configure(old, 'none');
  await sensors.configure(p, 'ultrasonic');
}

// start the sensor check fresh: the motor test moves the robot and changes readings
watch(step, (v) => v === 3 && resetChecks());
function onShow() {
  if (!steps.value.includes(step.value)) step.value = steps.value[0];
  unwatch = sensors.watch();
  resetChecks();
}
function onHide() {
  unwatch?.();
  unwatch = null;
}
</script>
