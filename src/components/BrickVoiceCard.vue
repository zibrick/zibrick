<template>
  <!-- record a sound on the phone, pick a voice, put it on the brick as a sound file -->
  <q-card flat bordered>
    <q-card-section>
      <div class="text-subtitle1">{{ $t('voice.brickTitle') }}</div>
      <div class="text-caption text-grey">{{ $t('voice.brickHint', { secs: CLIP_MAX_SECS }) }}</div>
      <div class="row items-center q-gutter-sm q-mt-sm">
        <q-btn round unelevated :color="recording ? 'negative' : 'primary'" :icon="recording ? 'stop' : 'mic'" :class="{ blink: recording }" :aria-label="$t(recording ? 'tiles.stopRec' : 'tiles.record')" @click="toggleRecord" />
        <q-btn round outline icon="play_arrow" :disable="!clip || !!recording" :aria-label="$t('tiles.listen')" @click="listen" />
        <span v-if="!clip && !recording" class="text-grey">{{ $t('voice.recordFirst') }}</span>
      </div>
      <template v-if="clip">
        <VoicePresets class="q-mt-sm" :voice="voice" @pick="pick">
          <button class="choice" :class="{ on: voice && !presetOf(voice) }" :aria-label="$t('voice.title')" :title="$t('voice.title')" @click="tuning = true"><q-icon name="tune" /></button>
        </VoicePresets>
        <div class="row items-end q-gutter-sm q-mt-md">
          <q-input v-model="name" dense outlined :label="$t('voice.fileName')" :suffix="'.' + ext" :maxlength="maxName" style="width: 220px" />
          <q-btn unelevated color="primary" icon="upload" :label="$t('voice.toBrick')" :loading="saving" :disable="!fileName" @click="save" />
        </div>
      </template>
    </q-card-section>
    <VoiceTuner v-model="tuning" v-model:voice="voice" :clip="clip" />
  </q-card>
</template>

<script setup>
import { ref, computed, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import { useQuasar } from 'quasar';
import VoicePresets from './VoicePresets.vue';
import VoiceTuner from './VoiceTuner.vue';
import { CLIP_MAX_SECS, recordClip } from '@/lib/clip.js';
import { VOICE_PRESETS, normVoice, presetOf } from '@/lib/voiceFx.js';
import { playVoice, voiceSamples } from '@/lib/voicePlayer.js';
import { encodeBrickSound } from '@/lib/rsound.js';
import { brickName } from '@/lib/names.js';
import { useConnectionStore } from '@/stores/connection.js';
import { useFilesStore } from '@/stores/files.js';

const conn = useConnectionStore();
const files = useFilesStore();
const { t } = useI18n();
const $q = useQuasar();

const ext = computed(() => conn.brick.soundExt ?? 'rso');
const maxName = computed(() => (ext.value === 'rso' ? 15 : 20)); // the NXT keeps 15.3 names
const clip = ref('');
const voice = ref(null);
const name = ref('voice1');
const fileName = computed(() => brickName(name.value, maxName.value).replace(/[^A-Za-z0-9_-]+/g, '_'));
const tuning = ref(false);
const saving = ref(false);

const recording = ref(null);
async function toggleRecord() {
  if (recording.value) return recording.value.stop();
  try {
    recording.value = await recordClip();
    const url = await recording.value.done;
    if (url) {
      clip.value = url;
      listen();
    }
  } catch (e) {
    $q.notify({ type: 'negative', message: t('tiles.micError', { msg: e.message }) });
  } finally {
    recording.value = null;
  }
}

let playing = null;
function listen() {
  playing?.stop();
  playing = playVoice(clip.value, voice.value);
}
function pick(id) {
  const { icon, ...v } = VOICE_PRESETS[id];
  voice.value = normVoice(v);
  listen();
}

async function save() {
  saving.value = true;
  try {
    const { samples, rate } = await voiceSamples(clip.value, voice.value);
    const file = `${fileName.value}.${ext.value}`;
    await files.put(file, encodeBrickSound(samples, rate));
    $q.notify({ type: 'positive', message: t('voice.saved', { name: file }) });
    await files.playSound(file);
  } catch (e) {
    $q.notify({ type: 'negative', message: e.message });
  } finally {
    saving.value = false;
  }
}

onBeforeUnmount(() => {
  recording.value?.stop();
  playing?.stop();
});
</script>

<style scoped>
.blink {
  animation: rec-blink 1s infinite;
}
@keyframes rec-blink {
  50% { opacity: 0.6; }
}
.choice {
  min-width: 52px;
  height: 52px;
  border: 1px solid rgba(128, 128, 128, 0.45);
  background: transparent;
  color: inherit;
  cursor: pointer;
  clip-path: var(--chamfer-sm);
}
.choice .q-icon {
  font-size: 28px;
}
.choice.on {
  outline: 3px solid var(--accent);
  outline-offset: -3px;
  background-color: var(--accent-soft);
}
</style>
