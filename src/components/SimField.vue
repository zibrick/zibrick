<template>
  <div class="sim-field">
    <canvas ref="canvas" />
    <div class="row items-center q-gutter-xs q-mt-xs">
      <q-btn dense flat size="sm" icon="restart_alt" :label="$t('sim.reset')" @click="brick?.reset()" />
      <q-btn dense flat size="sm" icon="cleaning_services" :label="$t('sim.clearTrail')" @click="clearTrail" />
      <q-space />
      <span v-if="conn.can('sensors')" class="text-caption text-grey">{{ $t('sim.status', { dist, line: onLine ? $t('common.yes') : $t('common.no') }) }}</span>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
import { SimTransport, FIELD, WORLD } from '../lib/simulator.js';
import { useMissionsStore } from '../stores/missions.js';
import { STAR_R } from '../lib/missions.js';
import { useDriveStore } from '../stores/drive.js';
import { useConnectionStore } from '../stores/connection.js';
import { useThemeStore } from '../stores/theme.js';
import { withAlpha } from '../lib/theme.js';

const drive = useDriveStore();
const conn = useConnectionStore();
const theme = useThemeStore();
const missions = useMissionsStore();
// canvas colors follow the theme (read every frame: cheap)
const FIELD_COLORS = {
  dark: { bg: '#05050a', grid: 'rgba(0,229,255,0.07)', line: '#3a3a48', wall: '#00e5ff', body: '#14141c', wheel: '#55556a' },
  light: { bg: '#f4f1e8', grid: 'rgba(0,0,0,0.05)', line: '#222', wall: '#8d6e63', body: '#333', wheel: '#333' },
};
// sensor ray and light-sensor dot only for models with sensors
let sensorsShown = true;
watch(() => conn.can('sensors'), (v) => (sensorsShown = v), { immediate: true });
const canvas = ref(null);
const dist = ref(0);
const onLine = ref(false);
let brick = SimTransport.brick;
let raf = 0;

// keep the simulated wheel motors in sync with the selected robot model (and a new simulated
// brick: connecting to a simulated hub may create one)
function syncDrive() {
  const r = drive.robot;
  const key = JSON.stringify(r);
  if (!brick || brick.drive.synced === key) return;
  brick.drive = {
    left: r.left, right: r.right, dirLeft: r.dirLeft, dirRight: r.dirRight, wheel: r.wheel, axle: r.axle,
    steer: r.steerMotor ?? undefined, dirSteer: r.dirSteer, turnRadius: r.turnRadius, synced: key,
  };
}
watch(() => drive.robot, syncDrive, { immediate: true, deep: true });

function clearTrail() {
  if (brick) brick.robot.trail = [];
}

function draw() {
  raf = requestAnimationFrame(draw);
  brick = SimTransport.brick;
  const c = canvas.value;
  if (!c || !brick) return;
  syncDrive();
  const w = c.clientWidth;
  const h = (w * FIELD.h) / FIELD.w;
  const dpr = window.devicePixelRatio || 1;
  if (c.width !== Math.round(w * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    c.style.height = h + 'px';
  }
  const k = (w / FIELD.w) * dpr;
  const g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  const col = FIELD_COLORS[theme.dark ? 'dark' : 'light'];
  const accent = theme.accent;
  g.fillStyle = col.bg;
  g.fillRect(0, 0, c.width, c.height);
  g.setTransform(k, 0, 0, k, 0, 0);

  // grid, 20 cm
  g.strokeStyle = col.grid;
  g.lineWidth = 0.5;
  g.beginPath();
  for (let x = 20; x < FIELD.w; x += 20) g.moveTo(x, 0), g.lineTo(x, FIELD.h);
  for (let y = 20; y < FIELD.h; y += 20) g.moveTo(0, y), g.lineTo(FIELD.w, y);
  g.stroke();

  // line track
  g.strokeStyle = col.line;
  g.lineWidth = 7;
  g.beginPath();
  g.ellipse(FIELD.w / 2, FIELD.h / 2, 100, 55, 0, 0, Math.PI * 2);
  g.stroke();

  // walls
  g.strokeStyle = col.wall;
  g.lineWidth = theme.dark ? 2 : 4;
  g.strokeRect(2, 2, FIELD.w - 4, FIELD.h - 4);

  // mission: crates, the parking box, stars (lib/missions.js)
  for (const o of WORLD.obstacles) {
    g.fillStyle = theme.dark ? '#2a2016' : '#c9a36b';
    g.strokeStyle = '#ffb000';
    g.lineWidth = 1.5;
    g.fillRect(o.x, o.y, o.w, o.h);
    g.strokeRect(o.x, o.y, o.w, o.h);
    g.beginPath(); // crate planks
    g.moveTo(o.x, o.y);
    g.lineTo(o.x + o.w, o.y + o.h);
    g.moveTo(o.x + o.w, o.y);
    g.lineTo(o.x, o.y + o.h);
    g.stroke();
  }
  const m = missions.current;
  if (m?.park) {
    g.strokeStyle = accent;
    g.lineWidth = 1.5;
    g.setLineDash([4, 3]);
    g.strokeRect(m.park.x, m.park.y, m.park.w, m.park.h);
    g.setLineDash([]);
    g.fillStyle = withAlpha(accent, 0.12);
    g.fillRect(m.park.x, m.park.y, m.park.w, m.park.h);
    g.fillStyle = accent;
    g.font = 'bold 14px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('P', m.park.x + m.park.w / 2, m.park.y + m.park.h / 2);
  }
  m?.stars.forEach((st, i) => {
    const got = missions.state.got.has(i);
    g.save();
    g.translate(st.x, st.y);
    g.fillStyle = got ? withAlpha('#ffcf3d', 0.25) : '#ffcf3d';
    if (!got && theme.dark) {
      g.shadowColor = '#ffcf3d';
      g.shadowBlur = 10 * dpr;
    }
    g.beginPath();
    for (let j = 0; j < 10; j++) {
      const rad = j % 2 ? STAR_R * 0.42 : STAR_R * 0.95;
      const a = -Math.PI / 2 + (j * Math.PI) / 5;
      g.lineTo(rad * Math.cos(a), rad * Math.sin(a));
    }
    g.closePath();
    g.fill();
    g.restore();
  });

  // trail
  const r = brick.robot;
  g.strokeStyle = withAlpha(accent, 0.7);
  g.lineWidth = 1.2;
  g.beginPath();
  r.trail.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();

  // ultrasonic ray
  const d = brick.wallDistance();
  dist.value = d;
  onLine.value = brick.onLine();
  g.save();
  g.translate(r.x, r.y);
  g.rotate(r.heading);
  if (sensorsShown && d < 255) {
    g.strokeStyle = 'rgba(92,177,214,0.6)';
    g.setLineDash([3, 3]);
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(6, 0);
    g.lineTo(6 + d, 0);
    g.stroke();
    g.setLineDash([]);
  }
  // robot body
  g.fillStyle = brick.bumped ? '#ff3b5c' : accent;
  g.strokeStyle = col.body;
  if (theme.dark) {
    g.shadowColor = brick.bumped ? '#ff3b5c' : accent;
    g.shadowBlur = 8 * dpr;
  }
  g.lineWidth = 1;
  g.beginPath();
  g.roundRect(-9, -8, 18, 16, 3);
  g.fill();
  g.shadowBlur = 0;
  g.stroke();
  // wheels; a car's front wheels turn with the steering
  g.fillStyle = col.wheel;
  if (brick.drive.steer != null) {
    g.fillRect(-8, -10, 6, 3);
    g.fillRect(-8, 7, 6, 3);
    const a = brick.steerFraction() * 0.5;
    for (const y of [-8.5, 8.5]) {
      g.save();
      g.translate(5, y);
      g.rotate(a);
      g.fillRect(-3, -1.5, 6, 3);
      g.restore();
    }
  } else {
    g.fillRect(-5, -10, 10, 3);
    g.fillRect(-5, 7, 10, 3);
  }
  // front marker + light sensor
  g.fillStyle = !sensorsShown ? col.body : brick.onLine() ? col.line : '#ff3b5c';
  g.beginPath();
  g.arc(6, 0, 2, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

onMounted(() => (raf = requestAnimationFrame(draw)));
onBeforeUnmount(() => cancelAnimationFrame(raf));
</script>

<style scoped>
.sim-field canvas {
  width: 100%;
  display: block;
  border: 1px solid var(--line, rgba(128, 128, 128, 0.4));
}
</style>
