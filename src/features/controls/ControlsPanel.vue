<template>
  <div class="controls-panel">
    <!-- schemes: one per build -->
    <div class="row items-center q-gutter-sm q-mb-md">
      <q-select
        v-if="controls.settings.schemes.length"
        :model-value="controls.scheme?.id"
        :options="controls.settings.schemes.map((s) => ({ value: s.id, label: s.name }))"
        emit-value
        map-options
        dense
        outlined
        :label="$t('controls.scheme')"
        style="min-width: 200px"
        @update:model-value="(v) => (controls.settings.current = v)"
      />
      <q-btn outline no-caps icon="add" :label="$t('controls.newScheme')" @click="controls.create()" />
      <q-btn v-if="controls.scheme" :outline="!editing" :unelevated="editing" :color="editing ? 'primary' : undefined" no-caps icon="edit" :label="$t('controls.edit')" @click="editing = !editing" />
      <q-btn v-if="controls.scheme" flat round dense icon="more_vert" :aria-label="$t('common.more')">
        <q-menu>
          <q-list dense style="min-width: 200px">
            <q-item v-close-popup clickable @click="rename"><q-item-section avatar><q-icon name="drive_file_rename_outline" /></q-item-section><q-item-section>{{ $t('controls.rename') }}</q-item-section></q-item>
            <q-item v-close-popup clickable @click="controls.duplicate(controls.scheme.id)"><q-item-section avatar><q-icon name="content_copy" /></q-item-section><q-item-section>{{ $t('controls.duplicate') }}</q-item-section></q-item>
            <q-item v-close-popup clickable @click="exportIt"><q-item-section avatar><q-icon name="download" /></q-item-section><q-item-section>{{ $t('controls.export') }}</q-item-section></q-item>
            <q-item v-close-popup clickable @click="fileInput.click()"><q-item-section avatar><q-icon name="upload_file" /></q-item-section><q-item-section>{{ $t('controls.import') }}</q-item-section></q-item>
            <q-separator />
            <q-item v-close-popup clickable @click="removeIt"><q-item-section avatar><q-icon name="delete" color="negative" /></q-item-section><q-item-section>{{ $t('controls.removeScheme') }}</q-item-section></q-item>
          </q-list>
        </q-menu>
      </q-btn>
      <q-btn v-if="!controls.scheme" flat no-caps icon="upload_file" :label="$t('controls.import')" @click="fileInput.click()" />
      <input ref="fileInput" type="file" accept=".zibrick,.json" hidden @change="importIt" />
    </div>

    <div v-if="!controls.scheme" class="empty column items-center q-pa-xl text-center">
      <q-icon name="tune" size="64px" color="primary" />
      <div class="text-h6 q-mt-md">{{ $t('controls.emptyTitle') }}</div>
      <div class="text-body2 text-grey q-mt-sm" style="max-width: 460px">{{ $t('controls.emptyText') }}</div>
      <q-btn unelevated color="primary" no-caps size="lg" icon="add" class="q-mt-lg" :label="$t('controls.newScheme')" @click="controls.create()" />
    </div>

    <template v-else>
      <!-- the robots this remote can drive (robot 1 and those added with "+" in the header) -->
      <div class="hubs row items-center q-gutter-sm q-mb-md">
        <q-chip v-for="slot in controls.hubSlots" :key="slot" outline :style="{ color: ROBOT_COLORS[slot] }" icon="smart_toy">
          {{ controls.hubLabel(slot) }}
          <span v-if="!controls.hubConnected(slot)" class="q-ml-xs text-caption">({{ $t('common.notConnected') }})</span>
        </q-chip>
        <span v-if="editing" class="text-caption text-grey">{{ $t('controls.moreRobotsHint') }}</span>
      </div>

      <div v-if="editing" class="row items-center q-gutter-sm q-mb-md">
        <span class="text-caption">{{ $t('controls.addControl') }}:</span>
        <q-btn v-for="type in CONTROL_TYPES" :key="type" outline dense no-caps :icon="TYPE_ICONS[type]" :label="$t('controls.types.' + type)" @click="addControl(type)" />
      </div>

      <!-- the remote itself -->
      <div class="pad row q-gutter-lg justify-center items-end">
        <div v-for="(c, i) in controls.scheme.controls" :key="c.id" class="slot column items-center">
          <ControlTile :c="c" />
          <div v-if="editing" class="row q-mt-xs">
            <q-btn flat dense round icon="chevron_left" :disable="i === 0" :aria-label="$t('controls.moveLeft')" @click="controls.moveControl(c.id, -1)" />
            <q-btn flat dense round icon="edit" :aria-label="$t('controls.editTitle')" @click="open(c.id)" />
            <q-btn flat dense round icon="chevron_right" :disable="i === controls.scheme.controls.length - 1" :aria-label="$t('controls.moveRight')" @click="controls.moveControl(c.id, 1)" />
          </div>
        </div>
        <div v-if="!controls.scheme.controls.length" class="text-grey q-pa-lg">{{ $t('controls.noControls') }}</div>
      </div>

      <div class="row justify-center q-mt-lg">
        <q-btn class="stop-btn" unelevated size="xl" icon="stop" :label="$t('common.stop')" @click="controls.stopAll()" />
      </div>
      <div class="text-caption text-grey text-center q-mt-md">{{ $t('controls.hint') }}</div>
    </template>

    <ControlEditor v-model="editorOpen" :id="editorId" />
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { tr } from '@/i18n/index.js';
import { CONTROL_TYPES } from '@/lib/controls.js';
import { safeName } from '@/lib/names.js';
import { useControlsStore } from '@/stores/controls.js';
import { ROBOT_COLORS } from '@/stores/fleet.js';
import { useConnectionStore } from '@/stores/connection.js';
import { saveBlob } from '@/stores/files.js';
import { useWhileMounted } from '@/composables/useWhileMounted.js';
import ControlTile from './ControlTile.vue';
import ControlEditor from './ControlEditor.vue';

const controls = useControlsStore();
const conn = useConnectionStore();
const $q = useQuasar();
const { t } = useI18n();
const editing = ref(false);
const editorOpen = ref(false);
const editorId = ref(null);
const fileInput = ref(null);
const TYPE_ICONS = { slider: 'height', button: 'radio_button_checked', toggle: 'toggle_on', cycle: 'settings_backup_restore', program: 'play_circle' };

function open(id) {
  editorId.value = id;
  editorOpen.value = true;
}
function addControl(type) {
  open(controls.addControl(type).id);
}
function rename() {
  $q.dialog({ title: t('controls.rename'), prompt: { model: controls.scheme.name, type: 'text', isValid: (v) => !!v.trim() }, cancel: true }).onOk((v) => {
    controls.scheme.name = v.trim().slice(0, 60);
  });
}
function removeIt() {
  const s = controls.scheme;
  $q.dialog({ title: t('controls.removeScheme'), message: t('controls.removeConfirm', { name: s.name }), cancel: true, ok: { color: 'negative', label: t('common.delete') } }).onOk(() => controls.remove(s.id));
}
function exportIt() {
  const s = controls.scheme;
  saveBlob(`${safeName(s.name) || 'remote'}.zibrick`, controls.exportScheme(s), 'application/json');
}
async function importIt(e) {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (!f) return;
  try {
    if (f.size > 1e6) throw new Error('too big');
    const s = controls.importScheme(JSON.parse(await f.text()));
    $q.notify({ message: t('controls.imported', { name: s.name }), timeout: 1500 });
  } catch {
    $q.notify({ type: 'negative', message: t('controls.importFailed') });
  }
}

useWhileMounted(() => {
  controls.start();
  return () => controls.stop();
});
</script>

<style scoped>
.pad {
  min-height: 280px;
}
.stop-btn {
  background: var(--stop) !important;
  color: #fff !important;
  min-width: 220px;
  min-height: 72px;
}
</style>
