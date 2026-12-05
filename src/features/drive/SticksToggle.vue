<template>
  <!-- one joystick or two (throttle + steering); swap sides for the left or the right hand -->
  <div class="row items-center no-wrap q-gutter-sm">
    <q-btn-toggle
      v-model="drive.settings.sticks"
      unelevated
      toggle-color="primary"
      :dense="dense"
      :options="[
        { value: 'one', icon: 'control_camera', attrs: { 'aria-label': $t('drive.sticksOne') } },
        { value: 'two', icon: 'sports_esports', attrs: { 'aria-label': $t('drive.sticksTwo') } },
      ]"
      @update:model-value="release"
    >
    </q-btn-toggle>
    <q-btn
      v-if="drive.settings.sticks === 'two' || swapOne"
      outline
      :dense="dense"
      icon="swap_horiz"
      :aria-label="$t('drive.sticksSwap')"
      @click="swap"
    >
      <q-tooltip v-if="!$q.platform.has.touch">{{ $t('drive.sticksSwap') }}</q-tooltip>
    </q-btn>
  </div>
</template>

<script setup>
import { useDriveStore } from '../../stores/drive.js';

defineProps({
  dense: { type: Boolean, default: false },
  // the fullscreen remote in landscape: one stick can swap sides with the buttons too
  swapOne: { type: Boolean, default: false },
});
const drive = useDriveStore();

// the stick that goes away must not keep driving
function release() {
  drive.setInput('joystick', 0, 0);
  drive.setInput('twinStick', 0, 0);
}
function swap() {
  drive.settings.sticksSwap = !drive.settings.sticksSwap;
  release();
}
</script>
