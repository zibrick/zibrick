<template>
  <!-- LEGO Mario or a micro:bit as a tilt controller (stores/tiltControllers.js) -->
  <div class="q-pl-sm q-pt-xs">
    <div class="row items-center no-wrap q-gutter-sm">
      <q-icon :name="icon" size="sm" />
      <span>{{ $t(`tiltCtl.${kind}.title`) }}</span>
      <template v-if="st.connected">
        <span class="text-caption text-grey ellipsis">{{ st.name }}</span>
        <q-btn :aria-label="$t('tiltCtl.calibrate')" flat dense round icon="my_location" @click="store.calibrate(kind)">
          <q-tooltip>{{ $t('tiltCtl.calibrate') }}</q-tooltip>
        </q-btn>
        <q-btn :aria-label="$t('legoRemote.disconnect')" flat dense round icon="link_off" @click="store.disconnect(kind)">
          <q-tooltip>{{ $t('legoRemote.disconnect') }}</q-tooltip>
        </q-btn>
      </template>
      <q-btn v-else outline dense no-caps no-wrap class="col-auto" icon="bluetooth" :loading="st.connecting" :label="$t('legoRemote.connect')" @click="store.connect(kind)" />
    </div>
    <div v-if="st.error" class="text-caption text-negative">{{ st.error }}</div>
    <template v-if="st.connected">
      <div class="row items-center q-gutter-sm q-mt-xs">
        <!-- where the stick is now: helps to set the directions -->
        <div class="dot-pad"><div class="dot" :style="{ left: `${50 + st.stick.x * 45}%`, top: `${50 - st.stick.y * 45}%` }" /></div>
        <q-toggle v-model="opts.swap" dense :label="$t('tiltCtl.swap')" />
        <q-toggle v-model="opts.flipX" dense :label="$t('tiltCtl.flipX')" />
        <q-toggle v-model="opts.flipY" dense :label="$t('tiltCtl.flipY')" />
      </div>
      <div class="text-caption text-grey">{{ $t(`tiltCtl.${kind}.using`) }}</div>
    </template>
    <div v-else class="text-caption text-grey">
      {{ $t(`tiltCtl.${kind}.hint`) }}
      <a v-if="kind === 'microbit'" class="text-primary" href="#" @click.prevent="showCode = !showCode">{{ $t('tiltCtl.microbit.code') }}</a>
    </div>
    <pre v-if="showCode && !st.connected" class="code q-mt-xs">{{ MAKECODE_SNIPPET }}</pre>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useTiltControllersStore } from '@/stores/tiltControllers.js';
import { MAKECODE_SNIPPET } from '@/lib/microbit.js';

const props = defineProps({ kind: { type: String, required: true } });
const store = useTiltControllersStore();
const st = computed(() => store.state[props.kind]);
const opts = computed(() => store.settings[props.kind]);
const icon = computed(() => (props.kind === 'mario' ? 'emoji_people' : 'developer_board'));
const showCode = ref(false);
</script>

<style scoped>
.dot-pad {
  position: relative;
  width: 36px;
  height: 36px;
  border: 1px solid var(--line-strong, rgba(128, 128, 128, 0.5));
  border-radius: 50%;
}
.dot {
  position: absolute;
  width: 8px;
  height: 8px;
  margin: -4px 0 0 -4px;
  border-radius: 50%;
  background: var(--q-primary);
}
.code {
  font-size: 12px;
  padding: 8px;
  white-space: pre-wrap;
  border: 1px solid var(--line, rgba(128, 128, 128, 0.3));
  user-select: all;
}
</style>
