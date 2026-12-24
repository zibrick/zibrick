<template>
  <!-- kids mode: the lock instead of the ⋮ menu. Held for a while, it asks a sum a grown-up solves. -->
  <button
    type="button"
    class="kid-lock"
    :class="{ holding }"
    :aria-label="$t('kid.holdToExit')"
    @pointerdown="start"
    @pointerup="cancel"
    @pointerleave="cancel"
    @pointercancel="cancel"
    @keydown.enter.prevent="ask"
    @contextmenu.prevent
  >
    <svg viewBox="0 0 36 36" class="ring" aria-hidden="true"><circle cx="18" cy="18" r="16" /></svg>
    <q-icon name="lock" size="20px" />
    <q-tooltip v-if="!$q.platform.has.touch">{{ $t('kid.holdToExit') }}</q-tooltip>
  </button>

  <q-dialog v-model="open" @show="focusInput">
    <q-card style="width: min(360px, 92vw)">
      <q-card-section class="text-h6">{{ $t('kid.question', sum) }}</q-card-section>
      <q-card-section class="q-pt-none">
        <q-input ref="input" v-model="answer" type="number" inputmode="numeric" outlined autofocus :error="wrong" :error-message="$t('kid.wrong')" @keydown.enter="check" />
      </q-card-section>
      <q-card-actions align="right">
        <q-btn v-close-popup flat :label="$t('common.close')" />
        <q-btn color="primary" unelevated :label="$t('kid.exit')" @click="check" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref, reactive, onBeforeUnmount } from 'vue';
import { useKidStore } from '@/stores/kid.js';

const HOLD_MS = 1500;
const kid = useKidStore();
const holding = ref(false);
const open = ref(false);
const answer = ref('');
const wrong = ref(false);
const input = ref(null);
const sum = reactive({ a: 0, b: 0 });
let timer = null;

function start(e) {
  if (e.button > 0) return;
  holding.value = true;
  timer = setTimeout(ask, HOLD_MS);
}
function cancel() {
  holding.value = false;
  clearTimeout(timer);
}
// a multiplication a six-year-old doesn't know yet
function ask() {
  cancel();
  sum.a = 3 + Math.floor(Math.random() * 7);
  sum.b = 3 + Math.floor(Math.random() * 7);
  answer.value = '';
  wrong.value = false;
  open.value = true;
}
function check() {
  if (Number(answer.value) === sum.a * sum.b) {
    open.value = false;
    kid.exit();
  } else {
    wrong.value = true;
    answer.value = '';
  }
}
const focusInput = () => input.value?.focus();
onBeforeUnmount(cancel);
</script>

<style scoped>
.kid-lock {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}
.ring {
  position: absolute;
  inset: 2px;
  transform: rotate(-90deg);
}
.ring circle {
  fill: none;
  stroke: var(--q-primary);
  stroke-width: 3;
  stroke-dasharray: 100.6;
  stroke-dashoffset: 100.6;
}
/* the ring fills while held */
.holding .ring circle {
  stroke-dashoffset: 0;
  transition: stroke-dashoffset 1.5s linear;
}
.kid-lock:focus-visible {
  outline: 2px solid var(--q-primary);
  border-radius: 50%;
}
</style>
