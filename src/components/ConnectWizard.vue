<template>
  <!-- Connect wizard: "What do you have?" by pictures → which one (if the kit is several models) →
       how to connect it, with the steps right there. Full screen on a phone. -->
  <q-dialog v-model="wiz.open" :maximized="$q.screen.lt.sm" transition-show="slide-up" transition-hide="slide-down" @hide="reset">
    <q-card class="wizard column no-wrap" :class="{ 'safe-area-dialog': $q.screen.lt.sm }">
      <div class="row items-center no-wrap q-px-sm q-py-xs wiz-head">
        <q-btn v-if="step !== 'kit'" flat round icon="arrow_back" :aria-label="$t('wizard.back')" @click="back" />
        <div class="text-h6 q-px-sm ellipsis col">{{ heading }}</div>
        <q-btn v-close-popup flat round icon="close" :aria-label="$t('help.ok')" />
      </div>

      <q-card-section class="col scroll q-pt-sm">
        <!-- 1. what do you have -->
        <template v-if="step === 'kit'">
          <div class="kit-grid">
            <button v-for="c in cards" :key="c.id" type="button" class="kit-tile" :class="{ current: !adding && c.models.includes(conn.brick.id) }" @click="pickCard(c)">
              <KitArt :art="c.art" :icon="c.icon" size="64px" />
              <span class="kit-name">{{ c.title ?? $t('wizard.other') }}</span>
            </button>
          </div>
          <q-btn v-if="wiz.robot === 1" class="full-width q-mt-md" outline size="lg" icon="smart_toy" :label="$t('wizard.noRobot')" no-caps @click="trySim" />
        </template>

        <!-- 2. which one -->
        <q-list v-else-if="step === 'model'" separator class="model-list">
          <q-item v-for="m in cardModels" :key="m.id" clickable class="q-py-md" @click="pickModel(m.id)">
            <q-item-section avatar><KitArt :art="card.art" :icon="card.icon" size="40px" /></q-item-section>
            <q-item-section>
              <q-item-label class="model-name">{{ tr(m.title) }}</q-item-label>
            </q-item-section>
            <q-item-section v-if="m.beta" side><q-badge outline color="orange-9" :label="$t('connect.beta')" /></q-item-section>
            <q-item-section side><q-icon name="chevron_right" /></q-item-section>
          </q-item>
        </q-list>

        <!-- 3. how to connect it -->
        <template v-else>
          <div class="row items-center no-wrap q-mb-md">
            <KitArt :art="card?.art" :icon="card?.icon" size="72px" />
            <div class="q-ml-md">
              <div class="model-name">{{ tr(brick.title) }}</div>
              <q-badge v-if="brick.beta" outline color="orange-9" :label="$t('connect.beta')" />
            </div>
          </div>
          <div class="column q-gutter-sm">
            <q-btn
              v-for="k in realKinds"
              :key="k"
              unelevated
              color="primary"
              size="lg"
              no-caps
              align="left"
              class="kind-btn"
              :disable="!support[k] || busy"
              :loading="busy === k"
              @click="connect(k)"
            >
              <q-icon :name="kindsOf[k]?.icon ?? 'link'" left />
              <div class="column items-start text-left">
                <div>{{ $t(kindsOf[k]?.label ?? k) }}</div>
                <div class="kind-hint">{{ support[k] ? (kindsOf[k]?.hint ? $t(kindsOf[k].hint) : '') : $t('wizard.unsupported') }}</div>
              </div>
            </q-btn>
            <q-btn v-if="hasSim" outline no-caps class="sim-btn" icon="smart_toy" :label="$t('empty.trySim')" :disable="!!busy" @click="connect('sim')" />
          </div>
          <q-expansion-item class="q-mt-md how" icon="help_outline" :label="$t('wizard.howTo')" :default-opened="$q.screen.gt.xs">
            <HelpGuide :brick="brick" class="q-pa-sm" />
          </q-expansion-item>
        </template>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { useConnectionStore } from '@/stores/connection.js';
import { useConnectWizard } from '@/stores/connectWizard.js';
import { BRICKS } from '@/lib/bricks/index.js';
import { useFleetStore } from '@/stores/fleet.js';
import { kitCards, cardOf } from '@/lib/kitChoices.js';
import { tr } from '@/i18n/index.js';
import { KINDS } from '@/lib/connectKinds.js';
import KitArt from './KitArt.vue';
import HelpGuide from './HelpGuide.vue';

const $q = useQuasar();
const { t } = useI18n();
const wiz = useConnectWizard();
// robot 0: a new robot ("+" in the header), added to the fleet when it connects
const adding = computed(() => wiz.robot === 0);
const conn = computed(() => useConnectionStore(adding.value ? 1 : wiz.robot));
const fleet = useFleetStore();
const step = ref('kit');
const card = ref(null);
const modelId = ref(null);
const busy = ref(null);

// robots 2–4 drive along: only models with motors
const models = computed(() => (wiz.robot === 1 ? conn.value.models : fleet.extraModels));
const cards = computed(() => kitCards(models.value));
const cardModels = computed(() => (card.value?.models ?? []).map((id) => BRICKS[id]));
const brick = computed(() => BRICKS[modelId.value] ?? conn.value.brick);
const kinds = computed(() => Object.keys(brick.value.transports));
const realKinds = computed(() => kinds.value.filter((k) => k !== 'sim'));
const hasSim = computed(() => kinds.value.includes('sim'));
const kindsOf = computed(() => Object.fromEntries([...new Set([...Object.keys(KINDS), ...Object.keys(brick.value.kindLabels ?? {})])].map((k) => [k, { ...KINDS[k], ...(brick.value.kindLabels?.[k] ?? {}) }])));
const support = computed(() => Object.fromEntries(Object.entries(brick.value.transports).map(([k, T]) => [k, T.isSupported ? T.isSupported() : true])));

const heading = computed(() => {
  if (step.value === 'kit') return t(adding.value ? 'fleet.addTitle' : 'wizard.title');
  if (step.value === 'model') return t('wizard.which');
  return t('wizard.how');
});

function reset() {
  step.value = 'kit';
  card.value = null;
  modelId.value = null;
  busy.value = null;
}
function back() {
  step.value = step.value === 'how' && card.value?.models.length > 1 ? 'model' : 'kit';
}
function pickCard(c) {
  card.value = c;
  if (c.models.length === 1) pickModel(c.models[0]);
  else step.value = 'model';
}
function pickModel(id) {
  modelId.value = id;
  card.value ??= cardOf(id);
  step.value = 'how';
}
async function connect(kind) {
  busy.value = kind;
  try {
    // the browser's chooser still opens within the click: setModel only waits for a disconnect
    if (adding.value) {
      const slot = fleet.add(brick.value.id);
      if (!slot) return;
      wiz.robot = slot; // a second try (chooser closed) connects the same robot
      await fleet.conn(slot).connect(kind);
    } else {
      await conn.value.setModel(brick.value.id);
      await conn.value.connect(kind);
    }
    wiz.open = false;
  } catch (e) {
    if (e.name !== 'NotFoundError') $q.notify({ type: 'negative', message: e.message, timeout: 6000 });
  } finally {
    busy.value = null;
  }
}
// "no robot": the simulator of the model already chosen
async function trySim() {
  modelId.value = conn.value.brick.transports.sim ? conn.value.brick.id : 'nxt';
  await connect('sim');
}
</script>

<style scoped>
.wizard {
  width: 760px;
  max-width: 100vw;
  max-height: 92vh;
}
.q-dialog__inner--maximized .wizard {
  max-height: none;
}
.wiz-head {
  border-bottom: 1px solid var(--line);
}
.kit-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
  gap: 10px;
}
@media (max-width: 380px) {
  .kit-grid {
    grid-template-columns: repeat(2, 1fr);
    gap: 8px;
  }
}
.kit-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 124px;
  padding: 14px 8px 10px;
  border: 1px solid var(--line-strong);
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  clip-path: var(--chamfer-sm);
  transition: border-color 0.15s, background 0.15s;
}
.kit-tile:hover,
.kit-tile:focus-visible {
  border-color: var(--q-primary);
  outline: none;
}
.kit-tile:active {
  background: color-mix(in srgb, var(--q-primary) 12%, transparent);
}
.kit-tile.current {
  border-color: var(--q-primary);
}
.kit-name {
  font-size: 0.85rem;
  line-height: 1.2;
  text-align: center;
}
.model-name {
  font-size: 1rem;
  text-transform: none;
  letter-spacing: 0;
}
.kind-btn {
  min-height: 64px;
}
.kind-btn :deep(.q-btn__content) {
  flex-wrap: nowrap;
  text-transform: none;
}
.sim-btn {
  min-height: 52px;
}
.kind-hint {
  font-size: 0.75rem;
  opacity: 0.8;
  line-height: 1.2;
  white-space: normal;
}
.how {
  border: 1px solid var(--line);
}
</style>
