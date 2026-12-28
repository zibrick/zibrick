<template>
  <ConnectPrompt v-if="!conn.connected" />
  <div v-else>
    <div class="row items-center q-gutter-sm q-mb-md">
      <q-btn color="primary" icon="refresh" :label="$q.screen.xs ? undefined : $t('common.refresh')" :aria-label="$t('common.refresh')" :loading="files.busy && !files.transfer" :disable="!conn.connected" @click="files.refresh(pattern)" />
      <q-select v-model="pattern" :options="patterns" dense outlined style="width: 110px" @update:model-value="files.refresh(pattern)" />
      <q-btn icon="upload" :label="$q.screen.xs ? $t('files.upload') : $t('files.uploadToBrick')" :disable="!conn.connected || files.busy" @click="fileInput.click()" />
      <input ref="fileInput" type="file" multiple hidden @change="onPick" />
      <q-btn icon="archive" :label="$q.screen.xs ? undefined : $t('files.backup')" :aria-label="$t('files.backup')" :disable="!conn.connected || files.busy" @click="files.backup()">
        <q-tooltip>{{ $t('files.backupHint') }}</q-tooltip>
      </q-btn>
      <q-btn icon="table_view" :label="$q.screen.xs ? undefined : $t('files.logs')" :aria-label="$t('files.logs')" :disable="!conn.connected || files.busy" @click="files.downloadLogs()">
        <q-tooltip>{{ $t('files.logsHint') }}</q-tooltip>
      </q-btn>
      <q-space />
      <div v-if="conn.can('programs') && files.currentProgram" class="row items-center q-gutter-sm">
        <q-badge color="positive">{{ $t('files.running', { name: files.currentProgram }) }}</q-badge>
        <q-btn dense color="negative" icon="stop" :label="$t('common.stop')" @click="files.stopProgram()" />
      </div>
      <q-btn v-else-if="conn.can('programs')" flat dense icon="stop" :label="$q.screen.xs ? undefined : $t('files.stopProgram')" :aria-label="$t('files.stopProgram')" :disable="!conn.connected" @click="files.stopProgram()" />
    </div>

    <q-linear-progress v-if="files.transfer" :value="files.transfer.done / files.transfer.total" size="20px" class="q-mb-md" rounded>
      <div class="absolute-full flex flex-center text-caption">
        {{ files.transfer.dir === 'up' ? '↑' : '↓' }} {{ files.transfer.name }}: {{ files.transfer.done }} / {{ files.transfer.total }}
      </div>
    </q-linear-progress>

    <div
      v-if="!$q.platform.is.mobile"
      class="dropzone text-grey q-mb-md"
      :class="{ over: dragOver }"
      @dragover.prevent="dragOver = true"
      @dragleave="dragOver = false"
      @drop.prevent="onDrop"
    >
      {{ $t('files.dropAny') }}
    </div>

    <q-table
      :rows="files.files"
      :columns="columns"
      row-key="name"
      dense
      flat
      bordered
      :pagination="{ rowsPerPage: 0 }"
      hide-bottom
      :no-data-label="$t('files.noData')"
    >
      <template #body-cell-name="props">
        <q-td :props="props">
          <q-icon :name="iconFor(props.row.name)" class="q-mr-sm" />{{ props.row.name }}
        </q-td>
      </template>
      <template #body-cell-actions="props">
        <q-td :props="props" class="q-gutter-xs">
          <q-btn :aria-label="$t('files.run')" v-if="conn.can('programs') && isProgram(props.row.name)" dense flat round icon="play_arrow" color="positive" @click="files.startProgram(props.row.name)">
            <q-tooltip>{{ $t('files.run') }}</q-tooltip>
          </q-btn>
          <q-btn :aria-label="$t('files.playSound')" v-if="props.row.name.endsWith('.rso')" dense flat round icon="music_note" @click="files.playSound(props.row.name)">
            <q-tooltip>{{ $t('files.playSound') }}</q-tooltip>
          </q-btn>
          <q-btn :aria-label="$t('files.download')" dense flat round icon="download" :disable="files.busy" @click="files.download(props.row.name)">
            <q-tooltip>{{ $t('files.download') }}</q-tooltip>
          </q-btn>
          <q-btn :aria-label="$t('common.delete')" dense flat round icon="delete" color="negative" :disable="files.busy" @click="confirmDelete(props.row.name)">
            <q-tooltip>{{ $t('common.delete') }}</q-tooltip>
          </q-btn>
        </q-td>
      </template>
    </q-table>
    <!-- NXT flash limits; other models say nothing -->
    <div v-if="conn.brick.id === 'nxt'" class="text-caption text-grey q-mt-sm">
      {{ $t('files.footer', { free: conn.device ? $t('common.kb', { v: (conn.device.freeFlash / 1024).toFixed(1) }) : '—' }) }}
    </div>
  </div>
</template>

<script setup>
import ConnectPrompt from '@/components/ConnectPrompt.vue';
import { ref, computed, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useQuasar } from 'quasar';
import { useConnectionStore } from '../../stores/connection.js';
import { useFilesStore, LOG_FILE } from '../../stores/files.js';

const $q = useQuasar();
const conn = useConnectionStore();
const files = useFilesStore();

const fileInput = ref(null);
const dragOver = ref(false);
const pattern = ref('*.*');
// the model's program files, and on the NXT its sounds, pictures and texts (not NXT patterns on an EV3)
const patterns = computed(() => [
  '*.*',
  ...[...(conn.brick.programExt ?? []), ...(conn.can('soundFiles') ? [conn.brick.soundExt ?? 'rso'] : []), ...(conn.brick.soundExt === 'rso' ? ['ric', 'txt', 'log', 'csv'] : [])].map((e) => '*.' + e),
]);
watch(patterns, (list) => !list.includes(pattern.value) && (pattern.value = '*.*'));

const { t } = useI18n();
const columns = computed(() => [
  { name: 'name', label: t('files.file'), field: 'name', align: 'left', sortable: true },
  { name: 'size', label: t('files.size'), field: 'size', align: 'right', sortable: true, format: (v) => t('files.bytes', { v }) },
  { name: 'actions', label: '', field: 'name', align: 'right' },
]);

const isProgram = (n) => (conn.brick.programExt ?? []).includes(n.split('.').pop().toLowerCase());
const iconFor = (n) =>
  isProgram(n) ? 'smart_toy' : /\.rso$/i.test(n) ? 'music_note' : /\.ric$/i.test(n) ? 'image' : LOG_FILE.test(n) ? 'table_view' : 'description';

// a .zip (the "Backup" archive) puts all its files back onto the brick
const isArchive = (f) => /\.zip$/i.test(f.name);

async function uploadAll(list) {
  for (const f of list) {
    try {
      await (isArchive(f) ? files.restore(f) : files.upload(f));
    } catch {
      break;
    }
  }
}

function onPick(e) {
  uploadAll([...e.target.files]);
  e.target.value = '';
}

function onDrop(e) {
  dragOver.value = false;
  if (conn.connected) uploadAll([...e.dataTransfer.files]);
}

function confirmDelete(name) {
  $q.dialog({ title: t('files.deleteConfirm'), message: name, cancel: true, ok: { color: 'negative', label: t('common.delete') } }).onOk(() => files.remove(name));
}
</script>

<style scoped>
.dropzone {
  border: 2px dashed rgba(128, 128, 128, 0.5);
  border-radius: 8px;
  padding: 16px;
  text-align: center;
}
.dropzone.over {
  border-color: var(--q-primary);
  color: var(--q-primary);
}
</style>
