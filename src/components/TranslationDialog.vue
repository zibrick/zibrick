<template>
  <!-- "My translation": download the texts, translate them anywhere, load the file back (i18n/custom.js) -->
  <q-dialog v-model="open">
    <q-card style="width: 560px; max-width: 95vw">
      <q-card-section class="row items-center q-pb-none">
        <div class="text-h6">{{ $t('translate.title') }}</div>
        <q-space />
        <q-btn flat round dense icon="close" :aria-label="$t('common.close')" v-close-popup />
      </q-card-section>

      <q-card-section>
        <ol class="q-pl-md q-my-none">
          <li>{{ $t('translate.step1') }}</li>
          <li>{{ $t('translate.step2') }}</li>
          <li>{{ $t('translate.step3') }}</li>
        </ol>
      </q-card-section>

      <q-card-section class="row items-center q-gutter-sm q-pt-none">
        <q-select v-model="base" :options="baseOptions" emit-value map-options dense outlined :label="$t('translate.base')" style="min-width: 150px" />
        <q-btn outline no-caps icon="download" :label="$t('translate.download')" @click="downloadTemplate()" />
        <q-btn color="primary" unelevated no-caps icon="upload" :label="$t('translate.load')" @click="fileInput.click()" />
        <input ref="fileInput" type="file" accept=".json,application/json" hidden @change="loadFile" />
      </q-card-section>

      <q-list v-if="mine.length" separator bordered class="q-mx-md">
        <q-item v-for="l in mine" :key="l.code">
          <q-item-section>
            <q-item-label>{{ l.name }} <span class="text-grey">({{ l.html }})</span></q-item-label>
            <q-item-label caption>{{ $t('translate.coverage', { n: l.keys, total: TOTAL_KEYS }) }}</q-item-label>
          </q-item-section>
          <q-item-section side>
            <div class="row no-wrap">
              <q-btn flat round dense icon="check_circle" :color="$i18n.locale === l.code ? 'primary' : undefined" :aria-label="$t('translate.use')" @click="setLanguage(l.code)"><q-tooltip>{{ $t('translate.use') }}</q-tooltip></q-btn>
              <q-btn flat round dense icon="download" :aria-label="$t('translate.continue')" @click="downloadTemplate(l.code)"><q-tooltip>{{ $t('translate.continue') }}</q-tooltip></q-btn>
              <q-btn flat round dense icon="delete" :aria-label="$t('common.delete')" @click="remove(l)" />
            </div>
          </q-item-section>
        </q-item>
      </q-list>

      <q-card-section class="text-caption text-grey">
        {{ $t('translate.share') }}
        <a :href="DISCUSSIONS_URL" target="_blank" rel="noopener" class="text-primary">GitHub Discussions</a>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { LANGUAGES, setLanguage, addCustomLanguage, removeCustomLanguage, locale } from '@/i18n/index.js';
import { parseTranslation, translationTemplate, TOTAL_KEYS, MAX_TRANSLATION_BYTES } from '@/i18n/custom.js';
import { DISCUSSIONS_URL } from '@/lib/project.js';
import { saveBlob } from '@/stores/files.js';

const open = defineModel({ type: Boolean, default: false });
const $q = useQuasar();
const { t } = useI18n();
const fileInput = ref(null);

const builtIn = computed(() => Object.entries(LANGUAGES).filter(([, l]) => !l.custom));
const baseOptions = computed(() => builtIn.value.map(([code, l]) => ({ value: code, label: l.name })));
const base = ref(LANGUAGES[locale()]?.custom ? 'en' : locale());
const mine = computed(() => Object.entries(LANGUAGES).filter(([, l]) => l.custom).map(([code, l]) => ({ code, ...l })));

// English under everything: a translation file always has every key, so nothing is forgotten
function merged(a, b) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b ?? {})) out[k] = v && typeof v === 'object' && typeof a?.[k] === 'object' ? merged(a[k], v) : v;
  return out;
}

async function downloadTemplate(code = base.value) {
  const lang = LANGUAGES[code];
  const en = LANGUAGES.en;
  const messages = merged(await en.messages(), await lang.messages());
  const blockly = { ...(await en.blockly()).default, ...(await lang.blockly()).default };
  const file = translationTemplate(lang.custom ? { base: 'en', messages, blockly, lang: lang.html, name: lang.name } : { base: code, messages, blockly });
  saveBlob(`zibrick-translation-${lang.custom ? lang.html : code}.json`, JSON.stringify(file, null, 2), 'application/json');
}

async function loadFile(e) {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    if (f.size > MAX_TRANSLATION_BYTES) throw new Error(t('translate.tooBig'));
    const c = parseTranslation(JSON.parse(await f.text()));
    const code = addCustomLanguage(c);
    await setLanguage(code);
    $q.notify({ type: 'positive', message: t('translate.loaded', { name: c.name, n: c.keys, total: TOTAL_KEYS }) });
  } catch (err) {
    $q.notify({ type: 'negative', message: t('translate.error', { msg: err.message }) });
  }
}

function remove(l) {
  $q.dialog({ title: t('translate.removeConfirm', { name: l.name }), cancel: true }).onOk(() => removeCustomLanguage(l.code));
}
</script>
