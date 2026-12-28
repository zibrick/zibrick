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
      <!-- the robot: its picture and name, a tap opens the wizard to pick another (not in kids mode) -->
      <template v-if="models.length > 1 && !kid.on">
        <q-item v-close-popup clickable class="q-py-sm" @click="wizard.show(robot), news.dismiss('wizard')">
          <NewDot id="wizard" />
          <q-item-section avatar><KitArt :art="card?.art" :icon="card?.icon" size="36px" /></q-item-section>
          <q-item-section>
            <q-item-label>{{ tr(conn.brick.title) }}</q-item-label>
            <q-item-label caption>{{ $t('wizard.change') }}</q-item-label>
          </q-item-section>
          <q-item-section side><q-icon name="chevron_right" /></q-item-section>
        </q-item>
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
import { brickHas } from '../lib/bricks/index.js';
import { KINDS } from '../lib/connectKinds.js';
import { cardOf } from '../lib/kitChoices.js';
import { useConnectWizard } from '../stores/connectWizard.js';
import KitArt from './KitArt.vue';
import NewDot from './NewDot.vue';
import { useNewsStore } from '../stores/news.js';

// robot: which robot slot (stores/robotSlot.js); robots 2–4 can be any model with motors, each with
// its own body on the simulator's field
const props = defineProps({ robot: { type: Number, default: 1 } });
const $q = useQuasar();
const conn = useConnectionStore(props.robot);
const kid = useKidStore();
const wizard = useConnectWizard();
const news = useNewsStore();
const models = computed(() => (props.robot === 1 ? conn.models : conn.models.filter((m) => brickHas(m, 'motors'))));

const card = computed(() => cardOf(conn.brick.id));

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
