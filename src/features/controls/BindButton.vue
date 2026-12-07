<template>
  <!-- a key or gamepad binding: press to wait for the key / gamepad part, × to remove it -->
  <q-btn-group outline>
    <q-btn outline no-caps :color="waiting ? 'primary' : undefined" :icon="waiting ? 'hourglass_top' : undefined" @click="$emit('learn')">
      <span class="q-mr-xs">{{ label }}:</span>
      <b class="mono">{{ value || '—' }}</b>
    </q-btn>
    <q-btn v-if="value" outline dense icon="close" :aria-label="$t('controls.clearBinding', { what: label })" @click="$emit('clear')" />
  </q-btn-group>
</template>

<script setup>
defineProps({ label: { type: String, required: true }, value: { type: String, default: '' }, waiting: { type: Boolean, default: false } });
defineEmits(['learn', 'clear']);
</script>

<style scoped>
.mono {
  font-family: var(--font-mono);
}
</style>
