<template>
  <!-- profiles: one set of programs, remotes and settings each (per child, per build, per kit) -->
  <q-dialog v-model="model" :maximized="$q.screen.lt.sm" @hide="adding = false">
    <q-card class="profiles">
      <q-card-section class="row items-center no-wrap">
        <q-icon name="account_circle" size="24px" class="q-mr-sm" />
        <div class="text-h6">{{ $t('profiles.title') }}</div>
        <q-space />
        <q-btn flat round dense icon="close" :aria-label="$t('common.close')" v-close-popup />
      </q-card-section>
      <q-card-section class="q-pt-none text-caption text-grey">{{ $t('profiles.hint') }}</q-card-section>

      <q-list separator>
        <q-item v-for="p in profiles.list" :key="p.id" :clickable="!p.current" :active="p.current" active-class="text-primary" @click="!p.current && profiles.switchTo(p.id)">
          <q-item-section avatar><q-icon :name="p.current ? 'radio_button_checked' : 'radio_button_unchecked'" /></q-item-section>
          <q-item-section>
            <q-item-label class="ellipsis">{{ p.name }}</q-item-label>
            <q-item-label caption>{{ p.model }} · {{ $t('profiles.programs', p.programs) }}</q-item-label>
          </q-item-section>
          <q-item-section side>
            <q-btn flat round dense icon="more_vert" :aria-label="$t('profiles.actions')" @click.stop>
              <q-menu auto-close>
                <q-list style="min-width: 190px">
                  <q-item clickable @click="rename(p)">
                    <q-item-section avatar><q-icon name="edit" /></q-item-section>
                    <q-item-section>{{ $t('profiles.rename') }}</q-item-section>
                  </q-item>
                  <q-item clickable @click="profiles.duplicate(p.id, $t('profiles.copyName', { name: p.name }))">
                    <q-item-section avatar><q-icon name="content_copy" /></q-item-section>
                    <q-item-section>{{ $t('profiles.duplicate') }}</q-item-section>
                  </q-item>
                  <q-item clickable @click="profiles.download(p.id)">
                    <q-item-section avatar><q-icon name="download" /></q-item-section>
                    <q-item-section>{{ $t('profiles.download') }}</q-item-section>
                  </q-item>
                  <q-item v-if="!p.current" clickable class="text-negative" @click="remove(p)">
                    <q-item-section avatar><q-icon name="delete" /></q-item-section>
                    <q-item-section>{{ $t('profiles.remove') }}</q-item-section>
                  </q-item>
                </q-list>
              </q-menu>
            </q-btn>
          </q-item-section>
        </q-item>
      </q-list>

      <q-card-section v-if="adding" class="q-gutter-sm">
        <q-input v-model="newName" dense outlined autofocus maxlength="40" :label="$t('profiles.name')" @keyup.enter="create" />
        <q-select v-model="newModel" :options="modelOptions" emit-value map-options dense outlined :label="$t('profiles.model')" />
        <q-toggle v-model="copyCurrent" :label="$t('profiles.copyCurrent', { name: profiles.current?.name ?? '' })" />
        <div class="row justify-end q-gutter-sm">
          <q-btn flat no-caps :label="$t('common.cancel')" @click="adding = false" />
          <q-btn unelevated no-caps color="primary" :disable="!newName.trim()" :label="$t('profiles.createOpen')" @click="create" />
        </div>
      </q-card-section>

      <q-card-actions v-else align="between">
        <q-btn flat no-caps icon="upload_file" :label="$t('profiles.openFile')" @click="fileInput.click()" />
        <q-btn unelevated no-caps color="primary" icon="add" :label="$t('profiles.add')" @click="startAdd" />
      </q-card-actions>
      <input ref="fileInput" type="file" accept=".zibrick,.json,application/json" hidden @change="openFile" />
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref, computed } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { useProfilesStore } from '@/stores/profiles.js';
import { BRICKS, brickIds } from '@/lib/bricks/index.js';
import { tr } from '@/i18n/index.js';

const model = defineModel({ type: Boolean });
const $q = useQuasar();
const { t } = useI18n();
const profiles = useProfilesStore();

const adding = ref(false);
const newName = ref('');
const newModel = ref(null);
const copyCurrent = ref(false);
const fileInput = ref(null);
// null: whatever model is chosen now; the profile can switch models later like any other
const modelOptions = computed(() => [
  { value: null, label: t('profiles.modelSame') },
  ...brickIds().map((id) => ({ value: id, label: tr(BRICKS[id].title) })).sort((a, b) => a.label.localeCompare(b.label)),
]);

function startAdd() {
  newName.value = '';
  newModel.value = null;
  copyCurrent.value = false;
  adding.value = true;
}
function create() {
  const name = newName.value.trim();
  if (!name) return;
  const id = profiles.create(name, { model: newModel.value, copyCurrent: copyCurrent.value });
  profiles.switchTo(id);
}
function rename(p) {
  $q.dialog({ title: t('profiles.rename'), prompt: { model: p.name, type: 'text', attrs: { maxlength: 40 } }, cancel: true }).onOk((name) => profiles.rename(p.id, name));
}
function remove(p) {
  $q.dialog({
    title: t('profiles.removeTitle', { name: p.name }),
    message: t('profiles.removeText', p.programs),
    cancel: true,
    ok: { label: t('profiles.remove'), color: 'negative', unelevated: true },
  }).onOk(() => profiles.remove(p.id));
}
async function openFile(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const json = JSON.parse(await file.text());
    const taken = new Set(profiles.list.map((p) => p.name));
    let name = json?.name ?? file.name.replace(/\.\w+$/, '');
    for (let i = 2; taken.has(name); i++) name = `${json.name} ${i}`;
    profiles.importFile(json, name);
    $q.notify({ type: 'positive', message: t('profiles.imported', { name }) });
  } catch {
    $q.notify({ type: 'negative', message: t('profiles.notProfile') });
  }
}
</script>

<style scoped>
.profiles {
  width: 480px;
  max-width: 100vw;
}
</style>
