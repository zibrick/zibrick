<template>
  <!-- share a program: a QR code to scan with another phone, the link to copy or send -->
  <q-dialog v-model="model">
    <q-card class="share-card">
      <q-card-section class="row items-center no-wrap">
        <div class="text-h6 ellipsis">{{ $t('share.title', { name }) }}</div>
        <q-space />
        <q-btn :aria-label="$t('common.close')" flat round dense icon="close" v-close-popup />
      </q-card-section>
      <q-card-section class="column items-center q-gutter-md">
        <q-spinner v-if="!link" size="48px" color="primary" />
        <template v-else>
          <svg v-if="qr" class="qr" :viewBox="`0 0 ${qr.size} ${qr.size}`" role="img" :aria-label="$t('share.qr')" shape-rendering="crispEdges">
            <rect :width="qr.size" :height="qr.size" fill="#fff" />
            <path :d="qr.path" fill="#000" />
          </svg>
          <div v-else class="text-caption text-grey">{{ $t('share.tooLong') }}</div>
          <div class="text-caption text-grey text-center">{{ $t('share.hint') }}</div>
          <q-input :model-value="link" readonly outlined dense class="full-width" @focus="(e) => e.target.select()" />
          <div class="row q-gutter-sm justify-center">
            <q-btn color="primary" unelevated no-caps icon="content_copy" :label="$t('share.copy')" @click="copy" />
            <q-btn v-if="canShare" outline no-caps icon="share" :label="$t('share.send')" @click="send" />
          </div>
        </template>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref, watch } from 'vue';
import { useQuasar, copyToClipboard } from 'quasar';
import { useI18n } from 'vue-i18n';
import qrcode from 'qrcode-generator';
import { encodeShare, shareLink, QR_MAX } from '@/lib/share.js';

const props = defineProps({ name: { type: String, default: '' }, project: { type: Object, default: null } });
const model = defineModel({ type: Boolean });
const $q = useQuasar();
const { t } = useI18n();
const link = ref('');
const qr = ref(null);
const canShare = !!navigator.share;

watch(model, async (open) => {
  if (!open || !props.project) return;
  link.value = '';
  qr.value = null;
  link.value = shareLink(await encodeShare(props.name, props.project));
  qr.value = link.value.length <= QR_MAX ? makeQr(link.value) : null;
});

// the QR code as one SVG path (a 4-module white margin around it)
function makeQr(text) {
  const q = qrcode(0, 'L');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let path = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) path += `M${c + 4} ${r + 4}h1v1h-1z`;
  return { size: n + 8, path };
}

async function copy() {
  await copyToClipboard(link.value);
  $q.notify({ type: 'positive', message: t('share.copied') });
}
function send() {
  navigator.share({ title: props.name, text: t('share.text', { name: props.name }), url: link.value }).catch(() => {});
}
</script>

<style scoped>
.share-card {
  width: min(440px, 92vw);
}
.qr {
  width: min(300px, 70vw);
  height: auto;
  display: block;
}
</style>
