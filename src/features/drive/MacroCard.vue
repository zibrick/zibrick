<template>
  <q-card flat bordered>
    <q-card-section>
      <div v-if="!noTitle" class="text-subtitle1">{{ $t('macro.title') }}</div>
      <div class="text-caption text-grey q-mb-sm">{{ $t('macro.hint') }}</div>
      <div class="row q-gutter-sm items-center">
        <q-btn
          v-if="!macro.state.recording"
          color="negative"
          icon="fiber_manual_record"
          :label="$t('macro.record')"
          :disable="!conn.connected || macro.state.playing"
          @click="macro.startRecording()"
        />
        <q-btn v-else color="negative" icon="stop" :label="$t('macro.stopRecording')" @click="macro.stopRecording()" />
        <q-btn
          v-if="!macro.state.playing"
          icon="play_arrow"
          :label="$t('macro.play')"
          :disable="!conn.connected || macro.state.recording || !macro.state.events.length"
          @click="macro.play()"
        />
        <q-btn v-else icon="stop" :label="$t('common.stop')" @click="macro.stop()" />
        <span class="text-caption">{{ $t('macro.events', macro.state.events.length) }} · {{ duration(macro.state.events) }}</span>
      </div>
      <div class="row q-gutter-sm q-mt-sm items-center">
        <q-input v-model="name" dense outlined :label="$t('macro.name')" class="col" />
        <q-btn :aria-label="$t('macro.save')" flat icon="save" :disable="!name || !macro.state.events.length" @click="save">
          <q-tooltip>{{ $t('macro.save') }}</q-tooltip>
        </q-btn>
      </div>
    </q-card-section>
    <q-list v-if="Object.keys(macro.saved).length" dense separator>
      <q-item v-for="(events, n) in macro.saved" :key="n">
        <q-item-section>
          <q-item-label>{{ n }}</q-item-label>
          <q-item-label caption>{{ $t('macro.events', events.length) }} · {{ duration(events) }}</q-item-label>
        </q-item-section>
        <q-item-section side>
          <div class="row">
            <q-btn :aria-label="$t('macro.play')" flat round dense icon="play_arrow" :disable="!conn.connected || macro.state.playing" @click="macro.play(events)" />
            <q-btn :aria-label="$t('macro.load')" flat round dense icon="file_open" @click="macro.state.events = [...events]">
              <q-tooltip>{{ $t('macro.load') }}</q-tooltip>
            </q-btn>
            <q-btn :aria-label="$t('files.download')" flat round dense icon="download" @click="exportMacro(n, events)" />
            <q-btn :aria-label="$t('common.delete')" flat round dense icon="delete" @click="delete macro.saved[n]" />
          </div>
        </q-item-section>
      </q-item>
    </q-list>
    <q-card-actions>
      <q-btn flat dense icon="upload" :label="$t('macro.import')" @click="fileInput.click()" />
      <input ref="fileInput" type="file" accept=".json,application/json" hidden @change="importMacro" />
    </q-card-actions>
  </q-card>
</template>

<script setup>
import { ref } from 'vue';
import { t } from '@/i18n/index.js';
import { safeName } from '@/lib/names.js';
import { useMacroStore } from '../../stores/macro.js';
import { useConnectionStore } from '../../stores/connection.js';
import { useLogStore } from '../../stores/log.js';
import { saveBlob } from '../../stores/files.js';

// noTitle: under a tab with the same name (DriveView)
defineProps({ noTitle: { type: Boolean, default: false } });

const macro = useMacroStore();
const conn = useConnectionStore();
const log = useLogStore();
const name = ref('');
const fileInput = ref(null);

const duration = (ev) => t('common.seconds', { v: ev.length ? (ev[ev.length - 1].at / 1000).toFixed(1) : 0 });

function save() {
  macro.saved[safeName(name.value) || 'macro'] = [...macro.state.events];
  name.value = '';
}

function exportMacro(n, events) {
  saveBlob(`${n}.json`, JSON.stringify(events, null, 1), 'application/json');
}

async function importMacro(e) {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const events = JSON.parse(await f.text());
    if (!Array.isArray(events)) throw new Error('expected an array of events');
    macro.saved[safeName(f.name.replace(/\.json$/, '')) || 'macro'] = events;
  } catch (err) {
    log.error(t('macro.importError', { msg: err.message }));
  }
  e.target.value = '';
}
</script>
