<template>
  <q-btn
    v-bind="$attrs"
    :disable="!conn.connected"
    class="action-btn"
    @pointerdown="start"
    @pointerup="end"
    @pointercancel="cancel"
    @pointerleave="cancel"
    @contextmenu.prevent
  >
    <slot />
    <q-tooltip v-if="!$q.platform.has.touch">{{ $t('drive.actionHint') }}</q-tooltip>
  </q-btn>
</template>

<script setup>
import { onBeforeUnmount } from 'vue';
import { useRobot } from './useRobot.js';
import { haptic } from '@/lib/haptics.js';

defineOptions({ inheritAttrs: false });
const { conn, action } = useRobot();

const LONG_MS = 500;
let timer = null;
let longFired = false;

function start() {
  longFired = false;
  haptic('press');
  timer = setTimeout(() => {
    longFired = true;
    timer = null;
    haptic('long');
    action(true);
  }, LONG_MS);
}
function end() {
  if (!timer) return;
  clearTimeout(timer);
  timer = null;
  if (!longFired) action(false);
}
function cancel() {
  clearTimeout(timer);
  timer = null;
}
// the button gone while held (the remote closed): no long press after it
onBeforeUnmount(cancel);
</script>

<style scoped>
.action-btn {
  touch-action: none;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
}
</style>
