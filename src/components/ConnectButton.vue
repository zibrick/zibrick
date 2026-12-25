<template>
  <q-btn
    v-if="conn.connected"
    flat
    icon="link_off"
    :label="$q.screen.gt.xs ? $t('connect.disconnect') : undefined"
    :aria-label="$t('connect.disconnect')"
    @click="conn.disconnect()"
  />
  <q-btn-dropdown
    v-else
    split
    unelevated
    color="primary"
    :icon="kindsOf[defaultKind]?.icon ?? 'link'"
    :label="$q.screen.gt.xs ? $t('connect.connect') : undefined"
    :aria-label="$t('connect.connect')"
    :loading="conn.status === 'connecting'"
    @click="connect(defaultKind)"
  >
    <q-list>
      <!-- only when there is more than one model to choose from (not in kids mode) -->
      <template v-if="models.length > 1 && !kid.on">
        <q-item-label header>{{ $t('connect.model') }}</q-item-label>
        <template v-for="g in groups" :key="g.family">
          <q-item-label v-if="groups.length > 1" header class="family q-pb-xs q-pt-sm">{{ g.title }}</q-item-label>
          <q-item v-for="m in g.models" :key="m.id" clickable dense @click="conn.setModel(m.id)">
            <q-item-section avatar>
              <q-icon :name="m.id === conn.brick.id ? 'radio_button_checked' : 'radio_button_unchecked'" size="xs" />
            </q-item-section>
            <q-item-section>{{ tr(m.title) }}</q-item-section>
            <q-item-section v-if="m.beta" side>
              <q-badge outline color="orange-9" :label="$t('connect.beta')" />
            </q-item-section>
          </q-item>
        </template>
        <q-separator />
      </template>

      <template v-for="kind in kinds" :key="kind">
        <q-separator v-if="kind === 'sim' && kinds.length > 1" />
        <q-item v-close-popup clickable :disable="!conn.support[kind]" @click="connect(kind)">
          <q-item-section avatar><q-icon :name="kindsOf[kind]?.icon ?? 'link'" /></q-item-section>
          <q-item-section>
            <q-item-label>{{ $t(kindsOf[kind]?.label ?? kind) }}</q-item-label>
            <q-item-label v-if="kindsOf[kind]?.hint" caption>{{ $t(kindsOf[kind].hint) }}</q-item-label>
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
import { useKidStore } from '../stores/kid.js';
import { FAMILIES, brickHas } from '../lib/bricks/index.js';

// robot: which robot slot (stores/robotSlot.js); robots 2–4 can be any model with motors, each with
// its own body on the simulator's field
const props = defineProps({ robot: { type: Number, default: 1 } });
const $q = useQuasar();
const conn = useConnectionStore(props.robot);
const kid = useKidStore();
const models = computed(() => (props.robot === 1 ? conn.models : conn.models.filter((m) => brickHas(m, 'motors'))));

// how each kind of transport looks in the menu (a model lists the kinds it supports)
const KINDS = {
  serial: { icon: 'bluetooth', label: 'connect.serial', hint: 'connect.serialHint' },
  usb: { icon: 'usb', label: 'connect.usb', hint: 'connect.usbHint' },
  ble: { icon: 'bluetooth', label: 'connect.ble', hint: 'connect.bleHint' },
  sim: { icon: 'smart_toy', label: 'connect.sim', hint: 'connect.simHint' },
};

// models grouped by family, families in FAMILIES order (unknown ones last)
const groups = computed(() => {
  const order = Object.keys(FAMILIES);
  const by = new Map();
  for (const m of models.value) {
    if (!by.has(m.family)) by.set(m.family, []);
    by.get(m.family).push(m);
  }
  return [...by.keys()]
    .sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99))
    .map((family) => ({ family, title: FAMILIES[family] ?? family, models: by.get(family) }));
});

const kinds = computed(() => Object.keys(conn.brick.transports));
// a model may name its ways of connecting itself (the RCX: USB tower, serial tower)
const kindsOf = computed(() => Object.fromEntries([...new Set([...Object.keys(KINDS), ...Object.keys(conn.brick.kindLabels ?? {})])].map((k) => [k, { ...KINDS[k], ...(conn.brick.kindLabels?.[k] ?? {}) }])));
// main button: the first real transport this browser supports, else the simulator
const defaultKind = computed(() => kinds.value.find((k) => k !== 'sim' && conn.support[k]) ?? (kinds.value.includes('sim') ? 'sim' : kinds.value.at(-1)));

async function connect(kind) {
  try {
    await conn.connect(kind);
  } catch (e) {
    if (e.name === 'NotFoundError') return; // user closed the chooser
    $q.notify({ type: 'negative', message: e.message, timeout: 6000 });
  }
}
</script>

<style scoped>
.family {
  font-size: 0.72rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  opacity: 0.8;
}
</style>
