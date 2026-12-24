<template>
  <div class="ctile column items-center" :style="{ '--c': color }">
    <div class="label ellipsis">{{ c.label || $t('controls.types.' + c.type) }}</div>
    <TiltHorizon v-if="c.type === 'tilt'" :robot="c.robot" compact />
    <SpringSlider
      v-else-if="c.type === 'slider'"
      :value="value"
      :spring="c.spring"
      :horizontal="c.horizontal"
      :color="color"
      :label="c.label || $t('controls.types.slider')"
      :rest="restPos(c)"
      :min="c.min"
      :max="c.max"
      :shown="shown"
      @input="(v) => controls.set(c.id, v)"
      @hold="(h) => controls.touch(c.id, h)"
    />
    <button
      v-else
      type="button"
      class="cbtn"
      :class="{ on: c.type === 'toggle' ? !!value : c.type === 'program' ? running : held }"
      :aria-label="c.label || $t('controls.types.' + c.type)"
      :aria-pressed="c.type === 'toggle' ? !!value : undefined"
      @pointerdown.prevent="down"
      @pointerup="up"
      @pointercancel="up"
      @pointerleave="up"
      @keydown.enter.space.prevent="!held && down()"
      @keyup.enter.space.prevent="up"
    >
      <q-icon :name="icon" size="44px" />
      <div v-if="c.type === 'program' && c.program" class="pos ellipsis prog">{{ c.program }}</div>
      <div v-if="c.type === 'cycle'" class="pos">{{ c.positions.indexOf(value) + 1 }}/{{ c.positions.length }}</div>
    </button>
    <div v-if="c.type !== 'tilt'" class="hint">
      <span v-if="c.type === 'slider'" class="num">{{ shown }}</span>
      <span v-if="c.param" class="param">{{ c.param }}</span>
      <span v-if="keys" class="kbd">{{ keys }}</span>
      <q-icon v-if="c.pad" name="sports_esports" size="14px" />
      <q-icon v-if="c.type === 'program' ? !c.program : !c.outputs.length && !c.param" name="link_off" size="14px" color="warning">
        <q-tooltip>{{ c.type === 'program' ? $t('controls.noProgram') : $t('controls.noOutputs') }}</q-tooltip>
      </q-icon>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useControlsStore } from '@/stores/controls.js';
import SpringSlider from './SpringSlider.vue';
import TiltHorizon from '@/components/TiltHorizon.vue';
import { CONTROL_COLORS, keyName } from './colors.js';
import { haptic } from '@/lib/haptics.js';
import { sliderValue, restPos } from '@/lib/controls.js';

const props = defineProps({ c: { type: Object, required: true } });
const controls = useControlsStore();
const held = ref(false);
const value = computed(() => controls.values[props.c.id] ?? 0);
const color = computed(() => CONTROL_COLORS[props.c.color] ?? CONTROL_COLORS.accent);
const shown = computed(() => (props.c.type === 'slider' ? sliderValue(props.c, value.value) : value.value));
const running = computed(() => controls.programRunning(props.c));
const icon = computed(() => ({ button: 'radio_button_checked', toggle: value.value ? 'toggle_on' : 'toggle_off', cycle: 'settings_backup_restore', program: running.value ? 'stop' : 'play_arrow' })[props.c.type]);
const keys = computed(() => {
  const k = props.c.keys;
  if (props.c.type === 'slider') return [k.plus, k.minus].filter(Boolean).map(keyName).join(' / ');
  return keyName(k.key);
});

function down() {
  held.value = true;
  haptic('tap');
  controls.press(props.c.id);
}
function up() {
  if (!held.value) return;
  held.value = false;
  controls.release(props.c.id);
}
</script>

<style scoped>
.ctile {
  gap: 6px;
  min-width: 110px;
}
.label {
  font-family: var(--font-display);
  max-width: 150px;
  text-align: center;
}
.cbtn {
  width: 112px;
  height: 112px;
  border-radius: 50%;
  border: 3px solid var(--c);
  background: color-mix(in srgb, var(--c) 10%, transparent);
  color: var(--c);
  cursor: pointer;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
.cbtn.on {
  background: var(--c);
  color: var(--on-accent);
  box-shadow: 0 0 18px color-mix(in srgb, var(--c) 60%, transparent);
}
.cbtn:focus-visible {
  outline: 2px solid var(--c);
  outline-offset: 3px;
}
.pos {
  font-family: var(--font-mono);
  font-size: 15px;
}
.prog {
  max-width: 90px;
  font-size: 12px;
}
.hint {
  display: flex;
  gap: 6px;
  align-items: center;
  min-height: 18px;
  color: var(--muted);
  font-size: 12px;
}
.num {
  font-family: var(--font-mono);
  min-width: 3ch;
  text-align: right;
}
.param {
  font-family: var(--font-mono);
  color: var(--q-primary);
}
.kbd {
  font-family: var(--font-mono);
  border: 1px solid var(--line-strong);
  border-radius: 4px;
  padding: 0 4px;
}
</style>
