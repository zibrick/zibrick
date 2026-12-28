<template>
  <div class="sim-field">
    <canvas ref="canvas" @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp" />
    <!-- the EV3 IR beacon's buttons (the beacon is shown while a simulated IR sensor is plugged in) -->
    <div v-if="beaconOn" class="row items-center q-gutter-xs q-mt-xs beacon-row">
      <span class="text-caption text-grey">{{ $t('sim.beacon') }}</span>
      <q-btn
        v-for="b in IR_BUTTONS"
        :key="b"
        dense
        unelevated
        size="sm"
        :color="b.startsWith('red') ? 'negative' : b.startsWith('blue') ? 'info' : 'grey-7'"
        :icon="b.endsWith('Up') ? 'arrow_upward' : b.endsWith('Down') ? 'arrow_downward' : 'radio_button_checked'"
        :aria-label="$t('ir.' + b)"
        @pointerdown="hold(b, true)"
        @pointerup="hold(b, false)"
        @pointerleave="hold(b, false)"
      />
      <span class="text-caption text-grey">{{ $t('sim.beaconHint') }}</span>
    </div>
    <div class="row items-center q-gutter-xs q-mt-xs">
      <q-btn dense flat size="sm" icon="restart_alt" :label="$t('sim.reset')" @click="each((b) => b.reset())" />
      <q-btn dense flat size="sm" icon="cleaning_services" :label="$t('sim.clearTrail')" @click="clearTrail" />
      <q-btn dense flat size="sm" icon="edit_road" :label="$t('field.edit')" :disable="!!missions.current" @click="(editing = true), news.dismiss('field')"><NewDot id="field" /></q-btn>
      <q-space />
      <span v-if="conn.can('sensors')" class="text-caption text-grey">{{ $t('sim.status', { dist, line: onLine ? $t('common.yes') : $t('common.no') }) }}</span>
    </div>
    <FieldEditor v-model="editing" />
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
import { FIELD_ROBOTS, FIELD, WORLD, activeField } from '../lib/simulator.js';
import { drawField, drawCrate } from '../lib/fieldDraw.js';
import FieldEditor from './FieldEditor.vue';
import { useSimFieldStore } from '../stores/simField.js';
import { IR_BUTTONS } from '../lib/irbeacon.js';
import { useMissionsStore } from '../stores/missions.js';
import { STAR_R } from '../lib/missions.js';
import { useDriveStore } from '../stores/drive.js';
import { useConnectionStore } from '../stores/connection.js';
import { ROBOT_COLORS } from '../stores/fleet.js';
import { useThemeStore } from '../stores/theme.js';
import { withAlpha } from '../lib/theme.js';
import NewDot from './NewDot.vue';
import { useNewsStore } from '@/stores/news.js';
const news = useNewsStore();

// every simulated robot on the field; `robot`: the one this view is about (its sensor line,
// its ultrasonic ray and IR beacon line)
const props = defineProps({ robot: { type: Number, default: 1 } });
const conn = useConnectionStore(props.robot);
const theme = useThemeStore();
const missions = useMissionsStore();
useSimFieldStore(); // puts the profile's field on the simulator
const editing = ref(false);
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
let raf = 0;
const onField = () => [...FIELD_ROBOTS.values()].filter((b) => b.running);
const each = (fn) => onField().forEach(fn);

// keep each simulated robot's wheel motors in sync with its robot model (and a new simulated
// brick: connecting to a simulated hub may create one)
function syncDrive(brick) {
  const r = useDriveStore(brick.number).robot;
  const key = JSON.stringify(r);
  if (brick.drive.synced === key) return;
  brick.drive = {
    left: r.left, right: r.right, dirLeft: r.dirLeft, dirRight: r.dirRight, wheel: r.wheel, axle: r.axle,
    steer: r.steerMotor ?? undefined, dirSteer: r.dirSteer, turnRadius: r.turnRadius, synced: key,
    ...(r.leftRear != null && r.rightRear != null && r.steerMotor == null ? { leftRear: r.leftRear, rightRear: r.rightRear } : {}),
  };
}

// the beacon: drag it on the field, hold its buttons below
const beaconOn = ref(false);
let dragging = false;
function fieldPoint(e) {
  const rect = canvas.value.getBoundingClientRect();
  return { x: ((e.clientX - rect.left) / rect.width) * FIELD.w, y: ((e.clientY - rect.top) / rect.height) * FIELD.h };
}
function onDown(e) {
  if (!WORLD.beacon.on) return;
  const p = fieldPoint(e);
  if (Math.hypot(p.x - WORLD.beacon.x, p.y - WORLD.beacon.y) > 14) return;
  dragging = true;
  canvas.value.setPointerCapture(e.pointerId);
}
function onMove(e) {
  if (!dragging) return;
  const p = fieldPoint(e);
  WORLD.beacon.x = Math.max(8, Math.min(FIELD.w - 8, p.x));
  WORLD.beacon.y = Math.max(8, Math.min(FIELD.h - 8, p.y));
}
function onUp() {
  dragging = false;
}
function hold(button, on) {
  const list = WORLD.beacon.buttons.filter((b) => b !== button);
  WORLD.beacon.buttons = on ? [...list, button] : list;
}

function clearTrail() {
  each((b) => (b.robot.trail = []));
}

function draw() {
  raf = requestAnimationFrame(draw);
  const robots = onField();
  // the robot this view is about, else the first one on the field
  const brick = robots.find((b) => b.number === props.robot) ?? robots[0];
  const c = canvas.value;
  if (!c || !brick) return;
  robots.forEach(syncDrive);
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

  // the floor: the standard oval line, or the user's field (lines, spots, walls, crates)
  drawField(g, activeField(), { col, dark: theme.dark });

  // walls
  g.strokeStyle = col.wall;
  g.lineWidth = theme.dark ? 2 : 4;
  g.strokeRect(2, 2, FIELD.w - 4, FIELD.h - 4);

  // mission: crates, the parking box, stars (lib/missions.js)
  for (const o of WORLD.obstacles) drawCrate(g, o, theme.dark);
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

  // the IR beacon: a grey box with the red window, a dashed line while the sensor sees it
  beaconOn.value = WORLD.beacon.on;
  if (WORLD.beacon.on) {
    const b = WORLD.beacon;
    if (brick.beaconSeen()) {
      g.strokeStyle = 'rgba(255,59,92,0.45)';
      g.setLineDash([2, 3]);
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(brick.robot.x, brick.robot.y);
      g.lineTo(b.x, b.y);
      g.stroke();
      g.setLineDash([]);
    }
    g.fillStyle = theme.dark ? '#555' : '#888';
    g.strokeStyle = col.body;
    g.lineWidth = 1;
    g.beginPath();
    g.roundRect(b.x - 7, b.y - 7, 14, 14, 3);
    g.fill();
    g.stroke();
    g.fillStyle = b.buttons.length ? '#ff3b5c' : '#b3002a';
    g.beginPath();
    g.arc(b.x, b.y, 3.5, 0, Math.PI * 2);
    g.fill();
  }

  dist.value = brick.wallDistance();
  onLine.value = brick.onLine();
  for (const b of robots) drawRobot(g, b, b === brick, robots.length > 1, col, dpr);
}

/** One robot: its trail, its ultrasonic ray (`main`: the robot of this view), body and wheels, number. */
function drawRobot(g, brick, main, numbered, col, dpr) {
  // robot 1 in the accent color, the others in their own (stores/fleet.js)
  const color = brick.number === 1 ? theme.accent : ROBOT_COLORS[brick.number];
  const r = brick.robot;
  g.strokeStyle = withAlpha(color, 0.7);
  g.lineWidth = 1.2;
  g.beginPath();
  r.trail.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();

  const d = main ? brick.wallDistance() : 255;
  g.save();
  g.translate(r.x, r.y);
  g.rotate(r.heading);
  if (main && sensorsShown && d < 255) {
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
  g.fillStyle = brick.bumped ? '#ff3b5c' : color;
  g.strokeStyle = col.body;
  if (theme.dark) {
    g.shadowColor = brick.bumped ? '#ff3b5c' : color;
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
  } else if (brick.drive.leftRear != null) {
    // mecanum: four wheels with slanted rollers (an X seen from above)
    for (const [x, y, s] of [[2, -10, 1], [2, 7, -1], [-8, -10, -1], [-8, 7, 1]]) {
      g.fillRect(x, y, 6, 3);
      g.strokeStyle = col.body;
      g.lineWidth = 0.6;
      g.beginPath();
      for (const dx of [1.5, 4.5]) {
        g.moveTo(x + dx - s, y);
        g.lineTo(x + dx + s, y + 3);
      }
      g.stroke();
    }
  } else {
    g.fillRect(-5, -10, 10, 3);
    g.fillRect(-5, 7, 10, 3);
  }
  // front marker + light sensor
  g.fillStyle = !main || !sensorsShown ? col.body : brick.onLine() ? col.line : '#ff3b5c';
  g.beginPath();
  g.arc(6, 0, 2, 0, Math.PI * 2);
  g.fill();
  g.restore();
  // several robots: the number on the body, upright
  if (numbered) {
    g.fillStyle = '#000';
    g.font = 'bold 9px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(brick.number), r.x - 1.5 * Math.cos(r.heading), r.y - 1.5 * Math.sin(r.heading));
  }
}

onMounted(() => (raf = requestAnimationFrame(draw)));
onBeforeUnmount(() => {
  cancelAnimationFrame(raf);
  WORLD.beacon.buttons = [];
});
</script>

<style scoped>
.sim-field canvas {
  width: 100%;
  display: block;
  border: 1px solid var(--line, rgba(128, 128, 128, 0.4));
}
</style>
