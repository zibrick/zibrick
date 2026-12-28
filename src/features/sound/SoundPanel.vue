<template>
  <ConnectPrompt v-if="!conn.connected" />
  <div v-else class="q-gutter-md">
    <!-- built-in sounds by number (Mi Robot) -->
    <q-card v-if="conn.can('sounds')" flat bordered>
      <q-card-section>
        <div class="text-subtitle1">{{ $t('sound.builtin') }}</div>
        <div class="sound-grid q-mt-sm">
          <q-btn v-for="n in soundCount" :key="n" unelevated color="primary" :label="String(n)" :disable="!conn.connected" @click="conn.run((c) => c.playSound(n))" />
        </div>
        <div v-if="conn.can('volume')" class="row items-center no-wrap q-gutter-sm q-mt-md" style="max-width: 360px">
          <q-icon name="volume_down" size="sm" />
          <q-slider v-model="volume" :min="0" :max="100" :step="10" label :disable="!conn.connected" @change="(v) => conn.run((c) => c.setVolume(v))" />
          <q-icon name="volume_up" size="sm" />
        </div>
      </q-card-section>
    </q-card>

    <q-card v-if="conn.can('tone')" flat bordered>
      <q-card-section>
        <div class="row items-center">
          <div class="text-subtitle1">{{ $t('sound.piano') }}</div>
          <q-space />
          <q-btn-toggle v-model="octave" dense unelevated :options="[3, 4, 5, 6].map((o) => ({ label: $q.screen.xs ? String(o) : $t('sound.octave', { o }), value: o }))" />
        </div>
        <div class="piano q-mt-sm">
          <button
            v-for="k in keys"
            :key="k.name + k.octave"
            :class="['key', k.black ? 'black' : 'white']"
            :disabled="!conn.connected"
            @pointerdown.prevent="press(k)"
          >
            <span>{{ k.label }}</span>
          </button>
        </div>
        <div class="row items-center q-gutter-md q-mt-sm">
          <span>{{ $t('sound.durationValue', { v: noteMs }) }}</span>
          <q-slider v-model="noteMs" :min="50" :max="1000" :step="50" style="max-width: 260px" />
          <span v-if="!$q.platform.has.touch" class="text-caption text-grey">{{ $t('sound.keysHint') }}</span>
        </div>
      </q-card-section>
    </q-card>

    <q-card v-if="conn.can('tone')" flat bordered>
      <q-card-section class="row q-gutter-md items-end">
        <q-input v-model.number="freq" type="number" inputmode="numeric" dense outlined :label="$t('sound.frequency')" hint="200–14000" style="width: 140px" />
        <q-input v-model.number="dur" type="number" inputmode="numeric" dense outlined :label="$t('sound.duration')" style="width: 140px" />
        <q-btn color="primary" icon="volume_up" :label="$t('sound.tone')" :disable="!conn.connected" @click="conn.run((n) => n.playTone(freq, dur))" />
        <q-btn flat icon="volume_off" :label="$t('sound.silence')" :disable="!conn.connected" @click="conn.run((n) => n.stopSound())" />
      </q-card-section>
    </q-card>

    <q-card v-if="conn.can('tone')" flat bordered>
      <q-card-section>
        <div class="text-subtitle1">{{ $t('sound.melodies') }}</div>
        <div class="text-caption text-grey">{{ $t('sound.melodyHint') }}</div>
        <div class="row q-gutter-sm q-my-sm">
          <q-btn v-for="(m, id) in MELODIES" :key="id" dense outline no-caps :label="$t('music.' + id)" @click="melody = m" />
        </div>
        <q-input v-model="melody" type="textarea" autogrow outlined dense :error="!!melodyError" :error-message="melodyError" />
        <div class="row q-gutter-sm q-mt-sm">
          <q-btn color="primary" icon="play_arrow" :label="$t('sound.play')" :disable="!conn.connected || playing || !!melodyError" @click="playMelody" />
          <q-btn v-if="playing" flat icon="stop" :label="$t('common.stop')" @click="stopFlag = true" />
        </div>
      </q-card-section>
    </q-card>

    <BrickVoiceCard v-if="conn.can(['soundFiles', 'files']) && canRecord()" />

    <!-- sound files stored on the brick: only models that have them -->
    <q-card v-if="conn.can(['soundFiles', 'files'])" flat bordered>
      <q-card-section>
        <div class="text-subtitle1">{{ $t('sound.files') }}</div>
        <div class="row q-gutter-sm q-mt-sm items-center">
          <q-btn flat icon="refresh" :label="$t('common.refresh')" :disable="!conn.connected" @click="files.refresh('*.' + soundExt)" />
          <q-toggle v-model="loopSound" :label="$t('sound.loop')" />
        </div>
        <div class="row q-gutter-sm q-mt-sm">
          <q-btn v-for="f in soundFiles" :key="f.name" dense outline no-caps icon="music_note" :label="f.name" @click="files.playSound(f.name, loopSound)" />
          <div v-if="!soundFiles.length" class="text-grey">{{ $t('sound.noFiles') }}</div>
        </div>
      </q-card-section>
    </q-card>
  </div>
</template>

<script setup>
import ConnectPrompt from '@/components/ConnectPrompt.vue';
import BrickVoiceCard from '@/components/BrickVoiceCard.vue';
import { canRecord } from '@/lib/clip.js';
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { useConnectionStore } from '../../stores/connection.js';
import { useFilesStore } from '../../stores/files.js';
import { useDriveStore } from '../../stores/drive.js';
import { noteToHz, parseMelody, MELODIES, PIANO_KEYS } from '../../lib/music.js';

const conn = useConnectionStore();
const files = useFilesStore();
const drive = useDriveStore();

const octave = ref(4);
const noteMs = ref(250);
const freq = ref(440);
const dur = ref(300);
const melody = ref(MELODIES.scale);
const playing = ref(false);
const stopFlag = ref(false);
const loopSound = ref(false);
const soundCount = computed(() => conn.nxt?.soundCount ?? 36);
const volume = ref(70);

const keys = computed(() => {
  const list = [];
  for (const o of [octave.value, octave.value + 1]) {
    for (const name of PIANO_KEYS) list.push({ name, octave: o, black: name.includes('#'), label: name.includes('#') ? '' : name + o });
  }
  list.push({ name: 'C', octave: octave.value + 2, black: false, label: 'C' + (octave.value + 2) });
  return list;
});

const soundExt = computed(() => conn.brick.soundExt ?? 'rso');
const soundFiles = computed(() => files.files.filter((f) => f.name.toLowerCase().endsWith('.' + soundExt.value)));

const melodyError = computed(() => {
  try {
    parseMelody(melody.value);
    return '';
  } catch (e) {
    return e.message;
  }
});

function press(k) {
  if (!conn.can('tone')) return;
  conn.run((n) => n.playTone(noteToHz(k.name + k.octave), noteMs.value));
}

async function playMelody() {
  playing.value = true;
  stopFlag.value = false;
  try {
    for (const [hz, ms] of parseMelody(melody.value)) {
      if (stopFlag.value || !conn.connected) break;
      if (hz) await conn.run((n) => n.playTone(hz, ms));
      await new Promise((r) => setTimeout(r, ms + 15));
    }
  } finally {
    playing.value = false;
  }
}

// Computer keyboard as piano (only when keyboard driving is off)
const KEYMAP = 'zsxdcvgbhnjmq2w3er5t6y7u'.split('');
function onKey(e) {
  if (drive.settings.keyboard || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  const i = KEYMAP.indexOf(e.key.toLowerCase());
  if (i < 0) return;
  const k = { name: PIANO_KEYS[i % 12], octave: octave.value + Math.floor(i / 12) };
  press(k);
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  stopFlag.value = true; // the melody stops when the tab is left
});
</script>

<style scoped>
.sound-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(52px, 1fr));
  gap: 6px;
}
.piano {
  display: flex;
  touch-action: pan-x;
  position: relative;
  height: 150px;
  user-select: none;
  overflow-x: auto;
}
.key {
  border: 1px solid #555;
  border-radius: 0 0 6px 6px;
  cursor: pointer;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding-bottom: 6px;
  font-size: 11px;
  touch-action: none;
}
.key.white {
  background: #fff;
  color: #333;
  width: 44px;
  min-width: 44px;
  height: 100%;
  z-index: 1;
}
.key.black {
  background: #222;
  color: #eee;
  width: 28px;
  min-width: 28px;
  height: 60%;
  margin: 0 -14px;
  z-index: 2;
}
.key:active:not(:disabled) {
  background: var(--q-primary);
}
.key:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
