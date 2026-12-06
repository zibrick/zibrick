<template>
  <!-- voice driving on the joystick itself: tap the microphone, say "forward", tap again to stop -->
  <q-btn
    v-if="voiceSupported"
    round
    unelevated
    :size="size"
    :color="voice.listening.value ? 'negative' : undefined"
    :outline="!voice.listening.value"
    :class="{ 'mic-on': voice.listening.value }"
    :icon="voice.listening.value ? 'mic' : 'mic_none'"
    :aria-label="$t('drive.voice')"
    :aria-pressed="voice.listening.value"
    @click.stop="voice.toggle"
  >
    <q-tooltip v-if="!$q.platform.has.touch">{{ $t('drive.voice') }}</q-tooltip>
  </q-btn>
</template>

<script setup>
import { useVoice, voiceSupported } from '@/composables/useVoice.js';

defineProps({ size: { type: String, default: 'md' } });
const voice = useVoice();
</script>

<style scoped>
.mic-on {
  animation: mic-pulse 1.4s ease-in-out infinite;
}
@keyframes mic-pulse {
  50% {
    box-shadow: 0 0 0 10px rgba(255, 59, 92, 0.25);
  }
}
@media (prefers-reduced-motion: reduce) {
  .mic-on {
    animation: none;
  }
}
</style>
