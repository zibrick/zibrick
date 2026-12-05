<template>
  <!-- seamless: doesn't block the app, the robot can still be driven while it's shown -->
  <q-dialog :model-value="consent.visible.value" seamless position="bottom" persistent>
    <q-card class="cookie-card">
      <q-card-section class="row items-center q-gutter-md no-wrap-sm">
        <div class="col-12 col-sm text-body2">{{ $t('consent.text') }}</div>
        <div class="row q-gutter-sm no-wrap">
          <q-btn unelevated color="primary" :label="$t('consent.accept')" @click="consent.choose('granted')" />
          <q-btn outline :label="$t('consent.decline')" @click="consent.choose('denied')" />
        </div>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { useConsent } from '@/composables/useConsent.js';

const consent = useConsent();
</script>

<style>
.cookie-card {
  width: 100%;
  max-width: 900px !important;
  margin-bottom: calc(8px + var(--safe-bottom, 0px));
}
</style>
