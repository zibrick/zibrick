<template>
  <!-- the brick's screen, read from its memory about once a second, and its buttons pressed from here -->
  <q-card flat bordered>
    <q-card-section class="row items-center no-wrap q-gutter-sm">
      <q-icon name="tv" size="sm" color="primary" />
      <div class="col">
        <div class="text-subtitle1">{{ $t('screen.title') }}</div>
        <div class="text-caption text-grey">{{ $t('screen.hint') }}</div>
      </div>
      <q-toggle v-if="!auto" v-model="watching" :aria-label="$t('screen.watch')" />
    </q-card-section>
    <q-card-section v-if="watching" class="q-pt-none column items-center q-gutter-sm">
      <canvas ref="canvas" class="lcd" :class="{ big: auto }" :width="size.w" :height="size.h" :style="{ aspectRatio: `${size.w} / ${size.h}` }" :aria-label="$t('screen.title')" />
      <div v-if="error" class="text-caption text-warning text-center">{{ $t('screen.failed', { msg: error }) }}</div>
      <div v-else-if="info" class="text-caption text-grey">{{ info.bytes }} B · {{ info.way }} · {{ info.ms }} ms</div>
      <BrickButtons :kind="fourWay ? 'ev3' : 'nxt'" class="q-mt-md" @press="press" />
    </q-card-section>
  </q-card>
</template>

<script setup>
import { ref, computed, watch, onBeforeUnmount, nextTick } from 'vue';
import { useConnectionStore } from '@/stores/connection.js';
import { Lcd } from '@/lib/lcd.js';
import BrickButtons from './BrickButtons.vue';

// auto: on its own tab the screen shows at once, bigger, and the keyboard presses the buttons
const props = defineProps({ auto: { type: Boolean, default: false } });
const conn = useConnectionStore();
const canvas = ref(null);
const watching = ref(false);
let timer = null;
let busy = false;
let again = false;
const error = ref('');
// what came last: size, how (the client's screenInfo) and how long it took; the client isn't
// reactive, so a copy
const info = ref(null);
// NXT: 100 × 64, left / enter / right; EV3: 178 × 128 with up and down too
const size = ref({ w: 100, h: 64 });
const fourWay = computed(() => conn.settings.model === 'ev3');

async function draw(screen) {
  const lcd = screen instanceof Lcd ? screen : Lcd.fromPages(screen, 100, 64);
  if (size.value.w !== lcd.w || size.value.h !== lcd.h) {
    size.value = { w: lcd.w, h: lcd.h };
    await nextTick();
  }
  const c = canvas.value;
  if (!c) return;
  const g = c.getContext('2d');
  const img = g.createImageData(lcd.w, lcd.h);
  const fg = getComputedStyle(c).color.match(/\d+/g)?.map(Number) ?? [190, 255, 0];
  for (let i = 0; i < lcd.px.length; i++) {
    const on = lcd.px[i];
    img.data.set(on ? [fg[0], fg[1], fg[2], 255] : [0, 0, 0, 0], i * 4);
  }
  g.putImageData(img, 0, 0);
}

// The next frame is asked for as soon as the last one came (an EV3 sends its screen in several
// pieces, so a fixed timer only added waiting); a button press asks for one at once.
async function poll() {
  if (!conn.connected || document.hidden) return;
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  const t0 = performance.now();
  try {
    await draw(await conn.nxt.getScreen());
    const si = conn.nxt.screenInfo;
    info.value = si ? { ...si, ms: Math.round(performance.now() - t0) } : null;
    error.value = '';
  } catch (e) {
    // a busy link (a file upload, a program's messages): the next try goes again; the EV3 may
    // refuse to give its screen at all, then the message stays
    if (conn.settings.model !== 'nxt') error.value = e.message;
  } finally {
    busy = false;
  }
  if (again) {
    again = false;
    poll();
  }
}

function loop() {
  clearTimeout(timer);
  if (!watching.value) return;
  const wait = 100;
  poll().finally(() => {
    if (watching.value) timer = setTimeout(loop, document.hidden ? 1000 : wait);
  });
}

async function press(name) {
  await conn.run((n) => n.pressButton(name));
  setTimeout(poll, 150);
}

watch(watching, async (on) => {
  clearTimeout(timer);
  timer = null;
  if (!on) return;
  await nextTick();
  loop();
});
watch(() => conn.connected, (c) => (watching.value = c && props.auto), { immediate: true });

const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Enter: 'enter', Escape: 'exit', Backspace: 'exit' };
function onKey(e) {
  const name = KEYS[e.key];
  if (!props.auto || !watching.value || !name || e.target.closest?.('input, textarea, [contenteditable]')) return;
  if ((name === 'up' || name === 'down') && !fourWay.value) return;
  e.preventDefault();
  press(name);
}
window.addEventListener('keydown', onKey);
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  watching.value = false;
  clearTimeout(timer);
});
</script>

<style scoped>
.lcd {
  width: 300px;
  max-width: 100%;
  image-rendering: pixelated;
  color: var(--q-primary);
  background: color-mix(in srgb, var(--q-primary) 6%, #05060a);
  border: 1px solid color-mix(in srgb, var(--q-primary) 40%, transparent);
  box-shadow: 0 0 16px color-mix(in srgb, var(--q-primary) 18%, transparent);
  padding: 6px;
  box-sizing: content-box;
}
.lcd.big {
  width: min(560px, calc(100vw - 64px));
}
</style>
