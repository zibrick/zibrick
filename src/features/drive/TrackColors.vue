<template>
  <!-- a train's color sensor: what each color on the track does. The color under the train now is lit up -->
  <div class="track-colors">
    <q-toggle v-model="drive.settings.trainBricks" :label="$t(train ? 'drive.trainBricks' : 'drive.floorColors')" />
    <div class="text-caption text-grey q-pl-xl">{{ hint }}</div>
    <div v-if="conn.connected && drive.trainColor != null" class="text-caption q-pl-xl">
      {{ $t('drive.trainColor', { v: colorName(drive.trainColor) }) }}
    </div>
    <q-expansion-item v-if="drive.settings.trainBricks" v-model="open" dense icon="palette" :label="$t('drive.trackColors')" class="q-mt-xs">
      <div class="q-pa-sm column q-gutter-xs">
        <div v-for="c in colors" :key="c" class="row no-wrap items-center q-gutter-sm color-row" :class="{ seen: drive.trainColor === c }">
          <div class="swatch" :style="{ background: COLOR_CSS[c] }" />
          <div class="color-name text-body2 ellipsis">{{ $t(`colors.${COLOR_NAMES[c]}`) }}</div>
          <q-select
            class="col"
            dense
            outlined
            emit-value
            map-options
            :model-value="drive.trackActions[c] ?? 'none'"
            :options="options"
            @update:model-value="(v) => drive.setTrackAction(c, v)"
          />
        </div>
        <q-btn flat dense no-caps icon="restart_alt" :label="$t('drive.trackColorsReset')" class="self-start" @click="drive.resetTrackActions()" />
      </div>
    </q-expansion-item>
  </div>
</template>

<script setup>
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDriveStore } from '../../stores/drive.js';
import { useConnectionStore } from '../../stores/connection.js';
import { portName } from '@/lib/bricks/index.js';
import { COLOR_NAMES, COLOR_CSS, actionsFor, colorsFor } from '../../lib/trackActions.js';

const drive = useDriveStore();
const conn = useConnectionStore();
const { t } = useI18n();
const duplo = computed(() => conn.settings.model === 'duplotrain');
const train = computed(() => !!drive.robot.train);
const colors = computed(() => colorsFor(drive.floorKind, conn.settings.model === 'ev3'));
const options = computed(() => actionsFor(duplo.value, train.value).map((a) => ({ value: a, label: t(`trackAction.${a}`) })));
const hint = computed(() => {
  if (duplo.value) return t('drive.trainBricksHint');
  if (train.value) return t('drive.trainBricksHintCity');
  return t('drive.floorColorsHint', { port: portName(conn.brick, drive.colorPort) });
});
// while the list is open, a robot's sensor is read even when standing: put it on a color and see the row light up
const open = ref(false);
let unwatch = null;
watch(open, (v) => {
  unwatch?.();
  unwatch = v ? drive.watchFloor() : null;
});
onBeforeUnmount(() => unwatch?.());
const colorName = (n) => `${COLOR_NAMES[n] ? t(`colors.${COLOR_NAMES[n]}`) : t('colors.none')} (${n})`;
</script>

<style scoped>
.swatch {
  width: 22px;
  height: 22px;
  border-radius: 4px;
  border: 1px solid rgba(128, 128, 128, 0.6);
  flex: none;
}
.color-name {
  width: 88px;
  flex: none;
}
.color-row {
  border-radius: 6px;
  padding: 2px 4px;
}
/* the color under the train right now: easy to see which row to change */
.color-row.seen {
  outline: 2px solid var(--q-primary);
}
</style>
