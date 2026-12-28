<template>
  <!-- tune a voice by hand: pitch, speed, robot buzz, echo; ready-made voices on top -->
  <q-dialog :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)">
    <q-card class="voice-tuner">
      <q-card-section class="row items-center q-pb-none">
        <div class="text-h6">{{ $t('voice.title') }}</div>
        <q-space />
        <q-btn flat round dense icon="close" :aria-label="$t('common.close')" v-close-popup />
      </q-card-section>
      <q-card-section>
        <VoicePresets :voice="value" @pick="pick" />
        <div v-for="s in SLIDERS" :key="s.key" class="q-mt-md">
          <div class="row items-center">
            <q-icon :name="s.icon" size="sm" class="q-mr-sm" />
            <span>{{ $t('voice.' + s.key) }}</span>
            <q-space />
            <span class="mono text-caption">{{ s.show(value[s.key]) }}</span>
          </div>
          <q-slider :model-value="value[s.key]" :min="s.min" :max="s.max" :step="s.step" :aria-label="$t('voice.' + s.key)" @update:model-value="(v) => set(s.key, v)" @change="play" />
        </div>
      </q-card-section>
      <q-card-actions align="right">
        <q-btn flat icon="restart_alt" :label="$t('voice.reset')" @click="pick('plain')" />
        <q-btn unelevated color="primary" icon="play_arrow" :label="$t('tiles.listen')" :disable="!clip" @click="play" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed, onBeforeUnmount } from 'vue';
import VoicePresets from './VoicePresets.vue';
import { PLAIN_VOICE, VOICE_PRESETS, VOICE_LIMITS, normVoice } from '@/lib/voiceFx.js';
import { playVoice } from '@/lib/voicePlayer.js';

const props = defineProps({
  modelValue: Boolean, // open
  voice: { type: Object, default: null },
  clip: { type: String, default: '' },
});
const emit = defineEmits(['update:modelValue', 'update:voice']);

const SLIDERS = [
  { key: 'pitch', icon: 'height', step: 1, show: (v) => (v > 0 ? '+' : '') + v },
  { key: 'speed', icon: 'speed', step: 0.05, show: (v) => '×' + v.toFixed(2) },
  { key: 'robot', icon: 'smart_toy', step: 0.1, show: (v) => Math.round(v * 100) + '%' },
  { key: 'echo', icon: 'landscape', step: 0.1, show: (v) => Math.round(v * 100) + '%' },
].map((s) => ({ ...s, min: VOICE_LIMITS[s.key][0], max: VOICE_LIMITS[s.key][1] }));

const value = computed(() => ({ ...PLAIN_VOICE, ...(props.voice ?? {}) }));
const set = (key, v) => emit('update:voice', normVoice({ ...value.value, [key]: v }));
function pick(id) {
  const { icon, ...v } = VOICE_PRESETS[id];
  emit('update:voice', normVoice(v));
  setTimeout(play);
}

let playing = null;
function play() {
  if (!props.clip) return;
  playing?.stop();
  playing = playVoice(props.clip, value.value);
}
onBeforeUnmount(() => playing?.stop());
</script>

<style scoped>
.voice-tuner {
  width: 420px;
  max-width: 94vw;
}
</style>
