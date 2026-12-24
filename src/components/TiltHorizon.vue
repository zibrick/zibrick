<template>
  <!-- the hub's tilt like an aircraft's attitude indicator: the horizon leans with roll, moves with pitch;
       compact: only the dial with roll and pitch under it (a tile of "My remote") -->
  <component :is="compact ? 'div' : QCard" v-bind="compact ? { class: 'tilt-compact column items-center' } : { flat: true, bordered: true, class: 'tilt-card' }">
    <component :is="compact ? 'div' : QCardSection" class="row items-center no-wrap" :class="compact ? 'column' : 'q-gutter-md'">
      <svg viewBox="-50 -50 100 100" class="horizon" :class="{ small: compact }" role="img" :aria-label="label">
        <defs>
          <clipPath :id="clipId"><circle r="44" /></clipPath>
        </defs>
        <circle r="44" class="face" />
        <g :clip-path="`url(#${clipId})`">
          <g :transform="`rotate(${-roll}) translate(0 ${pitchShift})`">
            <rect x="-100" y="0" width="200" height="200" class="ground" />
            <!-- hatching of the ground, like the grid of the app -->
            <line v-for="x in HATCH" :key="x" :x1="x" y1="0" :x2="x - 60" y2="60" class="hatch" />
            <line x1="-100" y1="0" x2="100" y2="0" class="line" />
            <!-- pitch ladder every 10° -->
            <g v-for="d in [-20, -10, 10, 20]" :key="d">
              <line :x1="d % 20 ? -7 : -13" :x2="d % 20 ? 7 : 13" :y1="-d * SCALE" :y2="-d * SCALE" class="mark" />
              <text v-if="!(d % 20)" x="16" :y="-d * SCALE + 2.2" class="mark-num">{{ Math.abs(d) }}</text>
            </g>
            <!-- roll pointer: turns with the horizon -->
            <path d="M 0 -40.5 L -3 -35.5 H 3 Z" class="pointer" :transform="`translate(0 ${-pitchShift})`" />
          </g>
        </g>
        <!-- roll scale: fixed marks at the top -->
        <line v-for="a in ROLL_MARKS" :key="a" x1="0" :y1="-44" x2="0" :y2="a % 30 ? -41 : -38.5" class="tick" :transform="`rotate(${a})`" />
        <circle r="44" class="rim" />
        <circle r="47.5" class="rim-out" />
        <!-- the robot: fixed in the middle -->
        <path d="M -26 0 H -10 L -5 5 M 26 0 H 10 L 5 5" class="robot" />
        <circle r="2" class="robot-dot" />
      </svg>
      <div v-if="compact" class="nums small">
        <div><span class="text-caption text-grey">{{ $t('test.roll') }}</span> {{ t ? `${Math.round(t.roll)}°` : '—' }}</div>
        <div><span class="text-caption text-grey">{{ $t('test.pitch') }}</span> {{ t ? `${Math.round(t.pitch)}°` : '—' }}</div>
      </div>
      <div v-else class="col">
        <div class="text-subtitle1">{{ $t('test.tilt') }}</div>
        <div class="nums">
          <div><span class="text-caption text-grey">{{ $t('test.pitch') }}</span> {{ t ? `${Math.round(t.pitch)}°` : '—' }}</div>
          <div><span class="text-caption text-grey">{{ $t('test.roll') }}</span> {{ t ? `${Math.round(t.roll)}°` : '—' }}</div>
          <div><span class="text-caption text-grey">{{ $t('test.heading') }}</span> {{ t ? `${Math.round(((t.yaw % 360) + 540) % 360) - 180}°` : '—' }}</div>
        </div>
        <div class="text-caption text-grey">{{ $t('test.tiltHint') }}</div>
      </div>
    </component>
  </component>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import { QCard, QCardSection } from 'quasar';
import { useFleetStore } from '../stores/fleet.js';

const props = defineProps({
  robot: { type: Number, default: 1 }, // which robot's hub (stores/fleet.js)
  compact: { type: Boolean, default: false },
});
let seq = 0;
const clipId = `horizon-clip-${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const SCALE = 1.4;
const HATCH = Array.from({ length: 30 }, (_, i) => -100 + i * 8 + 60);
const ROLL_MARKS = [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]; // px of the 100-px dial per degree of pitch
const { t: $t } = useI18n();
const fleet = useFleetStore();
const t = ref(null);
// the client keeps the latest tilt from the hub's notifications (not reactive): read it 10 times a second
let timer;
onMounted(() => {
  timer = setInterval(() => {
    const conn = fleet.conn(props.robot);
    const v = conn.connected && conn.can('imu') ? conn.nxt?.tilt : null;
    t.value = v ? { ...v } : null;
  }, 100);
});
onBeforeUnmount(() => clearInterval(timer));

const roll = computed(() => t.value?.roll ?? 0);
const pitchShift = computed(() => Math.max(-40, Math.min(40, (t.value?.pitch ?? 0) * SCALE)));
const label = computed(() => (t.value ? `${$t('test.pitch')} ${Math.round(t.value.pitch)}°, ${$t('test.roll')} ${Math.round(t.value.roll)}°` : $t('test.tilt')));
</script>

<style scoped>
.horizon {
  width: 120px;
  height: 120px;
  flex: none;
}
.horizon.small {
  width: 160px;
  height: 160px;
}
.nums.small {
  font-size: 0.95rem;
  gap: 0 10px;
  margin: 0;
  flex-wrap: nowrap;
}
.face {
  fill: color-mix(in srgb, var(--q-primary) 4%, transparent);
}
.ground {
  fill: color-mix(in srgb, var(--q-primary) 16%, transparent);
}
.hatch {
  stroke: var(--q-primary);
  stroke-opacity: 0.18;
  stroke-width: 0.6;
}
.line {
  stroke: var(--q-primary);
  stroke-width: 1.4;
  filter: drop-shadow(0 0 2px var(--q-primary));
}
.mark {
  stroke: var(--q-primary);
  stroke-opacity: 0.7;
  stroke-width: 0.8;
}
.mark-num {
  fill: var(--q-primary);
  fill-opacity: 0.7;
  font-family: var(--font-mono);
  font-size: 6px;
}
.pointer {
  fill: var(--q-primary);
}
.tick {
  stroke: var(--muted);
  stroke-width: 0.9;
}
.rim {
  fill: none;
  stroke: var(--line-strong);
  stroke-width: 1.2;
}
.rim-out {
  fill: none;
  stroke: var(--q-primary);
  stroke-opacity: 0.35;
  stroke-width: 0.8;
}
.robot {
  fill: none;
  stroke: currentColor;
  stroke-width: 2.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.robot-dot {
  fill: currentColor;
}
.nums {
  font-family: var(--font-mono);
  font-size: 1.1rem;
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 4px 0;
}
</style>
