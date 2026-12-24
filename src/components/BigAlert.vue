<template>
  <!-- what a child who doesn't read must notice: a big picture and a sound, over everything.
       The connection dropped, the battery runs low, the robot is stuck or tipping over. -->
  <!-- no leave transition: it waits for the next frame, and an overlay left behind would block the app -->
  <div v-if="alert" class="big-alert" role="alertdialog" aria-modal="true" :aria-label="title" @click="close">
    <div class="big-alert-card" :class="'tone-' + look.tone" @click.stop>
      <div v-if="fleet.many" class="robot" :style="{ background: ROBOT_COLORS[alert.slot] }">{{ alert.slot }}</div>
      <q-icon :name="look.icon" class="icon" />
      <div class="title">{{ title }}</div>
      <div v-if="look.hint" class="hint">{{ $t(look.hint) }}</div>
      <div class="row q-gutter-sm justify-center q-mt-md">
        <q-btn v-if="alert.kind === 'lost'" color="primary" unelevated size="lg" icon="link" :label="$t('alert.reconnect')" :loading="reconnecting" @click="reconnect" />
        <q-btn outline size="lg" icon="close" :label="$t('common.close')" @click="close" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useQuasar } from 'quasar';
import { useFleetStore, ROBOT_COLORS } from '@/stores/fleet.js';
import { playBrowserTone } from '@/lib/webaudio.js';
import { haptic } from '@/lib/haptics.js';

const { t } = useI18n();
const $q = useQuasar();
const fleet = useFleetStore();

const LOOKS = {
  lost: { icon: 'link_off', title: 'alert.lost', tone: 'negative', tones: [[660, 180], [440, 180], [330, 320]] },
  battery: { icon: 'battery_alert', title: 'alert.battery', hint: 'alert.batteryHint', tone: 'warning', tones: [[330, 150], [0, 100], [330, 150], [0, 100], [330, 150]] },
  stuck: { icon: 'block', title: 'alert.stuck', hint: 'alert.stuckHint', tone: 'warning', tones: [[200, 400]], autoClose: 4000 },
  rollover: { icon: 'screen_rotation', title: 'alert.rollover', hint: 'alert.motorsStopped', tone: 'negative', tones: [[880, 120], [660, 120], [880, 120], [660, 120]] },
};

const alert = ref(null); // { kind, slot }
const look = computed(() => LOOKS[alert.value?.kind] ?? LOOKS.lost);
const title = computed(() => (alert.value ? t(look.value.title) : ''));
let closeTimer = null;

function beep(seq) {
  let at = 0;
  for (const [hz, ms] of seq) {
    if (hz) setTimeout(() => playBrowserTone(hz, ms), at);
    at += ms;
  }
}

function show(kind, slot) {
  alert.value = { kind, slot };
  clearTimeout(closeTimer);
  const l = LOOKS[kind];
  beep(l.tones);
  if (kind === 'battery') haptic('warn'); // lost, stuck and rollover vibrate where they happen
  if (l.autoClose) closeTimer = setTimeout(close, l.autoClose);
}

function close() {
  clearTimeout(closeTimer);
  const a = alert.value;
  alert.value = null;
  if (!a) return;
  const d = fleet.drive(a.slot);
  if (a.kind === 'stuck') d.stuck = false;
  if (a.kind === 'rollover') d.gyro.rollover = false;
}

const reconnecting = ref(false);
async function reconnect() {
  const c = fleet.conn(alert.value.slot);
  const kind = c.lost;
  reconnecting.value = true;
  try {
    await c.connect(kind ?? undefined);
    close();
  } catch (e) {
    if (e.name !== 'NotFoundError') $q.notify({ type: 'negative', message: e.message, timeout: 6000 });
  } finally {
    reconnecting.value = false;
  }
}

// every robot: the events of its connection and its driving
const lowWarned = new Set(); // robots already warned about the battery since connecting
watch(
  () => fleet.settings.robots.map((s) => {
    const c = fleet.conn(s);
    const d = fleet.drive(s);
    return { s, lost: c.lost, connected: c.connected, low: !!c.battery?.low, stuck: d.stuck, rollover: d.gyro.rollover };
  }),
  (now, before = []) => {
    const was = Object.fromEntries(before.map((r) => [r.s, r]));
    for (const r of now) {
      const p = was[r.s] ?? {};
      if (!r.connected) lowWarned.delete(r.s);
      if (r.lost && !p.lost) show('lost', r.s);
      else if (r.low && !p.low && !lowWarned.has(r.s)) {
        lowWarned.add(r.s);
        show('battery', r.s);
      } else if (r.rollover && !p.rollover) show('rollover', r.s);
      else if (r.stuck && !p.stuck) show('stuck', r.s);
      // over by itself (reconnected, back on its wheels): the picture goes too
      if (alert.value?.slot === r.s) {
        const k = alert.value.kind;
        if ((k === 'lost' && r.connected) || (k === 'rollover' && !r.rollover) || (k === 'stuck' && !r.stuck)) alert.value = null;
      }
    }
  },
);
</script>

<style scoped>
.big-alert {
  position: fixed;
  inset: 0;
  z-index: 7000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.6);
  padding: 16px;
}
.big-alert-card {
  position: relative;
  width: min(440px, 100%);
  padding: 28px 20px 20px;
  text-align: center;
  background: #101018;
  border: 2px solid currentColor;
  clip-path: var(--chamfer);
}
.body--light .big-alert-card {
  background: #fff;
}
.tone-negative {
  color: #ff3b5c;
}
.tone-warning {
  color: #ffb300;
}
/* on white the yellow and the red need to be darker to be read */
.body--light .tone-warning {
  color: #9a5b00;
}
.body--light .tone-negative {
  color: #d1123a;
}
.icon {
  font-size: 120px;
  animation: big-alert-pulse 1s ease-in-out infinite;
}
.title {
  font-family: var(--font-display);
  font-size: 1.6rem;
  font-weight: 700;
  margin-top: 8px;
}
.hint {
  margin-top: 6px;
  color: var(--muted);
}
.robot {
  position: absolute;
  top: 12px;
  left: 12px;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  color: #000;
  font-family: var(--font-mono);
  font-weight: 700;
  font-size: 18px;
  line-height: 36px;
}
.big-alert-card .q-btn--outline {
  color: inherit;
}
@keyframes big-alert-pulse {
  50% {
    transform: scale(1.08);
  }
}
@media (prefers-reduced-motion: reduce) {
  .icon {
    animation: none;
  }
}
.big-alert {
  animation: big-alert-in 0.2s ease-out;
}
@keyframes big-alert-in {
  from {
    opacity: 0;
  }
}
</style>
