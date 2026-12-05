<template>
  <q-btn
    v-if="conn.connected"
    flat
    icon="link_off"
    :label="$q.screen.gt.xs ? $t('connect.disconnect') : undefined"
    @click="conn.disconnect()"
  />
  <q-btn-dropdown
    v-else
    split
    unelevated
    color="primary"
    :icon="KINDS[defaultKind]?.icon ?? 'link'"
    :label="$q.screen.gt.xs ? $t('connect.connect') : undefined"
    :loading="conn.status === 'connecting'"
    @click="connect(defaultKind)"
  >
    <q-list>
      <!-- only when there is more than one model to choose from -->
      <template v-if="conn.models.length > 1">
        <q-item-label header>{{ $t('connect.model') }}</q-item-label>
        <q-item v-for="m in conn.models" :key="m.id" clickable dense @click="conn.setModel(m.id)">
          <q-item-section avatar>
            <q-icon :name="m.id === conn.brick.id ? 'radio_button_checked' : 'radio_button_unchecked'" size="xs" />
          </q-item-section>
          <q-item-section>{{ tr(m.title) }}</q-item-section>
          <q-item-section v-if="m.beta" side>
            <q-badge outline color="orange-9" :label="$t('connect.beta')" />
          </q-item-section>
        </q-item>
        <q-separator />
      </template>

      <template v-for="kind in kinds" :key="kind">
        <q-separator v-if="kind === 'sim' && kinds.length > 1" />
        <q-item v-close-popup clickable :disable="!conn.support[kind]" @click="connect(kind)">
          <q-item-section avatar><q-icon :name="KINDS[kind]?.icon ?? 'link'" /></q-item-section>
          <q-item-section>
            <q-item-label>{{ $t(KINDS[kind]?.label ?? kind) }}</q-item-label>
            <q-item-label v-if="KINDS[kind]?.hint" caption>{{ $t(KINDS[kind].hint) }}</q-item-label>
          </q-item-section>
        </q-item>
      </template>
    </q-list>
  </q-btn-dropdown>
</template>

<script setup>
import { computed } from 'vue';
import { useQuasar } from 'quasar';
import { useConnectionStore } from '../stores/connection.js';
import { tr } from '../i18n/index.js';

const $q = useQuasar();
const conn = useConnectionStore();

// how each kind of transport looks in the menu (a model lists the kinds it supports)
const KINDS = {
  serial: { icon: 'bluetooth', label: 'connect.serial', hint: 'connect.serialHint' },
  usb: { icon: 'usb', label: 'connect.usb', hint: 'connect.usbHint' },
  ble: { icon: 'bluetooth', label: 'connect.ble', hint: 'connect.bleHint' },
  sim: { icon: 'smart_toy', label: 'connect.sim', hint: 'connect.simHint' },
};

const kinds = computed(() => Object.keys(conn.brick.transports));
// main button: the first real transport this browser supports, else the simulator
const defaultKind = computed(() => kinds.value.find((k) => k !== 'sim' && conn.support[k]) ?? (kinds.value.includes('sim') ? 'sim' : kinds.value[0]));

async function connect(kind) {
  try {
    await conn.connect(kind);
  } catch (e) {
    if (e.name === 'NotFoundError') return; // user closed the chooser
    $q.notify({ type: 'negative', message: e.message, timeout: 6000 });
  }
}
</script>
