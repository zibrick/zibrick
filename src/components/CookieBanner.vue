<template>
  <!-- seamless: doesn't block the app, the robot can still be driven while it's shown.
       A thin bar: one short line and two small buttons; "More" shows the full text. -->
  <q-dialog :model-value="consent.visible.value" seamless position="bottom" persistent>
    <q-card class="cookie-card" :class="{ 'with-nav': $q.screen.lt.md }">
      <div class="row items-center q-px-sm q-py-xs cookie-row">
        <div class="col-12 col-sm row items-center no-wrap">
          <q-icon name="cookie" size="20px" class="q-mr-sm text-grey" />
          <div class="col cookie-text">
            {{ more ? $t('consent.text') : $t('consent.short') }}
            <a v-if="!more" href="#" class="text-primary" @click.prevent="more = true">{{ $t('consent.more') }}</a>
          </div>
        </div>
        <div class="col-12 col-sm-auto row justify-end no-wrap">
          <q-btn dense unelevated no-caps color="primary" class="q-ml-sm q-px-sm" :label="$t('consent.accept')" @click="consent.choose('granted')" />
          <q-btn dense flat no-caps class="q-ml-xs q-px-sm" :label="$t('consent.decline')" @click="consent.choose('denied')" />
        </div>
      </div>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref } from 'vue';
import { useConsent } from '@/composables/useConsent.js';

const consent = useConsent();
const more = ref(false);
</script>

<style>
.cookie-card {
  width: 100%;
  max-width: 760px !important;
  margin-bottom: calc(8px + var(--safe-bottom, 0px));
}
/* phones and tablets: above the bottom navigation */
.cookie-card.with-nav {
  margin-bottom: calc(64px + var(--safe-bottom, 0px));
}
.cookie-text {
  font-size: 0.8rem;
  line-height: 1.25;
}
</style>
