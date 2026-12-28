<template>
  <!-- command palette, like in code editors: Ctrl+K (⌘K) or Ctrl+Shift+P, type, Enter -->
  <q-dialog v-model="model" position="top" transition-show="jump-down" transition-hide="fade" @show="onShow">
    <q-card class="palette q-mt-xl">
      <q-input
        ref="input"
        v-model="query"
        borderless
        dense
        class="palette-input q-px-md"
        :placeholder="$t('cmd.placeholder')"
        :aria-label="$t('cmd.title')"
        role="combobox"
        aria-autocomplete="list"
        :aria-activedescendant="list.length ? 'cmd-' + active : undefined"
        @keydown="onKey"
      >
        <template #prepend><q-icon name="search" /></template>
        <template #append><kbd class="text-mono">Esc</kbd></template>
      </q-input>
      <q-separator />
      <q-list ref="listEl" class="palette-list scroll" role="listbox" dense>
        <q-item
          v-for="(c, i) in list"
          :id="'cmd-' + i"
          :key="c.id"
          clickable
          role="option"
          :aria-selected="i === active"
          :active="i === active"
          active-class="palette-active"
          @click="runCommand(c)"
          @mousemove="active = i"
        >
          <q-item-section avatar><q-icon :name="c.icon ?? 'chevron_right'" /></q-item-section>
          <q-item-section>
            <q-item-label class="ellipsis">{{ c.title }}</q-item-label>
          </q-item-section>
          <q-item-section side class="palette-side">
            <kbd v-if="c.keys" class="text-mono">{{ c.keys }}</kbd>
            <span v-else class="text-caption">{{ recentIds.includes(c.id) && !query ? $t('cmd.recent') : c.group }}</span>
          </q-item-section>
        </q-item>
        <q-item v-if="!list.length">
          <q-item-section class="text-grey">{{ $t('cmd.empty') }}</q-item-section>
        </q-item>
      </q-list>
      <q-separator />
      <div class="palette-foot text-caption q-px-md q-py-xs">{{ $t('cmd.hint') }}</div>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { featuresFor } from '@/features/index.js';
import { useConnectionStore } from '@/stores/connection.js';
import { useDriveStore } from '@/stores/drive.js';
import { useProgramStore } from '@/stores/program.js';
import { persistedRef } from '@/composables/persisted.js';
import { searchCommands } from '@/lib/commandSearch.js';
import { sendToBlocks } from '@/lib/commandBus.js';
import { useConnectWizard } from '@/stores/connectWizard.js';

// app-level commands the layout owns (help, competition, theme, language…)
const props = defineProps({ extra: { type: Array, default: () => [] } });
const model = defineModel({ type: Boolean });
const $q = useQuasar();
const { t } = useI18n();
const router = useRouter();
const conn = useConnectionStore();
const drive = useDriveStore();
const program = useProgramStore();
const wizard = useConnectWizard();

const query = ref('');
const active = ref(0);
const input = ref(null);
const listEl = ref(null);
const recentIds = persistedRef('commands.recent', []);

const KIND_LABEL = { serial: 'connect.serial', usb: 'connect.usb', ble: 'connect.ble', sim: 'connect.sim' };

function toBlocks(action, arg) {
  router.push('/blocks');
  sendToBlocks(action, arg);
}
async function connect(kind) {
  try {
    await conn.connect(kind);
  } catch (e) {
    if (e.name !== 'NotFoundError') $q.notify({ type: 'negative', message: e.message, timeout: 6000 });
  }
}

// only what the selected model can do (no dead commands, like no dead buttons)
const commands = computed(() => {
  const go = t('cmd.g_go');
  const robot = t('cmd.g_robot');
  const prog = t('cmd.g_program');
  const kit = t('cmd.g_model');
  const list = [];
  for (const f of featuresFor(conn.can)) list.push({ id: 'go:' + f.id, title: t('cmd.go', { v: t(f.title) }), icon: f.icon, group: go, run: () => router.push('/' + f.id) });

  if (conn.connected) {
    list.push({ id: 'stopAll', title: t('app.stopAll'), icon: 'emergency', group: robot, keys: 'Esc', keywords: 'stop стоп', run: () => drive.stopAll() });
    if (conn.can('motors') && drive.robot.actionMotor != null) list.push({ id: 'action', title: t('drive.action'), icon: 'bolt', group: robot, run: () => drive.action() });
    list.push({ id: 'disconnect', title: t('connect.disconnect'), icon: 'link_off', group: robot, run: () => conn.disconnect() });
  } else {
    for (const kind of Object.keys(conn.brick.transports)) {
      if (!conn.support[kind]) continue;
      list.push({ id: 'connect:' + kind, title: `${t('connect.connect')}: ${t(conn.brick.kindLabels?.[kind]?.label ?? KIND_LABEL[kind] ?? kind)}`, icon: conn.brick.kindLabels?.[kind]?.icon ?? (kind === 'sim' ? 'smart_toy' : kind === 'usb' ? 'usb' : 'bluetooth'), group: robot, keywords: conn.brick.title, run: () => connect(kind) });
    }
  }

  if (program.running) list.push({ id: 'stopProgram', title: t('cmd.stopProgram'), icon: 'stop', group: prog, run: () => program.stop() });
  else list.push({ id: 'run', title: t('cmd.run'), icon: 'play_arrow', group: prog, keywords: 'старт start', run: () => toBlocks('run') });
  list.push({ id: 'new', title: t('blocks.new'), icon: 'add', group: prog, run: () => toBlocks('new') });
  const actions = [
    ['share', 'qr_code_2', 'share.action'],
    ['export', 'download', 'blocks.export'],
    ['import', 'upload', 'blocks.import'],
    ['backup', 'inventory_2', 'blocks.backup'],
  ];
  if (conn.can('rxePrograms|rbfPrograms')) actions.push(['toBrick', 'save_alt', 'blocks.toBrick']);
  if (conn.brick.family === 'spike') actions.push(['llsp3', 'output', 'blocks.exportLego']);
  for (const [id, icon, label] of actions) list.push({ id: 'blocks:' + id, title: t(label), icon, group: prog, run: () => toBlocks(id) });
  for (const [value, icon, label] of [['blocks', 'extension', 'blocks.modeBlocks'], ['icons', 'emoji_symbols', 'blocks.icons'], ['tiles', 'apps', 'tiles.mode']]) {
    if (program.settings.editor === value) continue;
    list.push({ id: 'editor:' + value, title: t('cmd.editor', { v: t(label) }), icon, group: prog, run: () => (router.push('/blocks'), (program.settings.editor = value)) });
  }
  for (const name of Object.keys(program.projects)) {
    if (name === program.current) continue;
    list.push({ id: 'open:' + name, title: t('cmd.open', { v: name }), icon: 'description', group: prog, run: () => toBlocks('open', name) });
  }

  if (conn.models.length > 1 && !conn.connected) list.push({ id: 'wizard', title: t('wizard.pick'), icon: 'apps', group: kit, keywords: 'robot kit model', run: () => wizard.show(1) });
  for (const m of conn.models) {
    if (m === conn.brick) continue;
    list.push({ id: 'model:' + m.id, title: t('cmd.model', { v: m.title }), icon: 'precision_manufacturing', group: kit, run: () => conn.setModel(m.id) });
  }
  return [...list, ...props.extra];
});

const list = computed(() => searchCommands(commands.value, query.value, recentIds.value).slice(0, 60));
watch(query, () => (active.value = 0));

function runCommand(c) {
  model.value = false;
  recentIds.value = [c.id, ...recentIds.value.filter((id) => id !== c.id)].slice(0, 6);
  // after the dialog is gone: a command may open another dialog
  setTimeout(() => Promise.resolve(c.run()).catch((e) => $q.notify({ type: 'negative', message: e.message })), 0);
}

function onKey(e) {
  const n = list.value.length;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!n) return;
    active.value = (active.value + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
    nextTick(() => document.getElementById('cmd-' + active.value)?.scrollIntoView({ block: 'nearest' }));
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (list.value[active.value]) runCommand(list.value[active.value]);
  }
}
function onShow() {
  query.value = '';
  active.value = 0;
  input.value?.focus();
}

// Ctrl+K / ⌘K and Ctrl+Shift+P, by key position (works with a Russian layout too)
function onGlobalKey(e) {
  const mod = e.ctrlKey || e.metaKey;
  if (!mod || e.altKey) return;
  if ((e.code === 'KeyK' && !e.shiftKey) || (e.code === 'KeyP' && e.shiftKey)) {
    e.preventDefault();
    e.stopPropagation();
    model.value = !model.value;
  }
}
onMounted(() => window.addEventListener('keydown', onGlobalKey, true));
onBeforeUnmount(() => window.removeEventListener('keydown', onGlobalKey, true));
</script>

<style scoped>
.palette {
  width: min(640px, 94vw);
  max-width: none;
}
.palette-input :deep(input) {
  font-size: 1.05rem;
}
.palette-list {
  max-height: min(60vh, 460px);
}
.palette-active {
  background: var(--accent-soft);
  color: inherit;
}
.palette-side {
  opacity: 0.7;
}
.palette-foot {
  opacity: 0.7;
}
kbd {
  font-size: 0.75rem;
  padding: 1px 6px;
  border: 1px solid rgba(128, 128, 128, 0.45);
  border-radius: 3px;
}
</style>
