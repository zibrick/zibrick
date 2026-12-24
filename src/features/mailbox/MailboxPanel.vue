<template>
  <ConnectPrompt v-if="!conn.connected" />
  <div v-else class="row q-col-gutter-md">
    <div class="col-12 col-md-6">
      <q-card flat bordered>
        <q-card-section>
          <div class="text-subtitle1">{{ $t('mailbox.sendTitle') }}</div>
          <div class="text-caption text-grey q-mb-sm">
            <span v-html="$t('mailbox.sendHint')" />
          </div>
          <div class="row q-gutter-sm items-center">
            <q-select v-model="inbox" :options="inboxOptions" emit-value map-options dense outlined :label="$t('mailbox.box')" class="col-auto" style="min-width: 116px" />
            <q-input v-model="text" dense outlined :label="$t('mailbox.message')" maxlength="58" counter class="col" @keyup.enter="send" />
            <q-btn :aria-label="$t('share.send')" color="primary" icon="send" :disable="!conn.connected || !text" @click="send" />
          </div>
          <div class="row q-gutter-xs q-mt-sm preset-row">
            <q-btn v-for="q in quick" :key="q" dense outline no-caps :label="q" :disable="!conn.connected" @click="mailbox.send(inbox, q)" />
          </div>
        </q-card-section>
        <q-list dense separator class="msg-list">
          <q-item v-for="(m, i) in mailbox.sent" :key="i">
            <q-item-section>
              <q-item-label>{{ m.text }}</q-item-label>
              <q-item-label caption>{{ $t('mailbox.boxN', { n: m.box + 1 }) }} · {{ m.t.toLocaleTimeString() }}</q-item-label>
            </q-item-section>
          </q-item>
        </q-list>
      </q-card>
    </div>

    <div class="col-12 col-md-6">
      <q-card flat bordered>
        <q-card-section>
          <div class="text-subtitle1">{{ $t('mailbox.receiveTitle') }}</div>
          <div class="text-caption text-grey q-mb-sm">
            <span v-html="$t('mailbox.receiveHint')" />
          </div>
          <q-toggle v-model="mailbox.settings.enabled" :label="$t('mailbox.poll')" />
          <q-select
            v-model="mailbox.settings.watch"
            :options="outboxOptions"
            emit-value
            map-options
            multiple
            use-chips
            dense
            outlined
            :label="$t('mailbox.responseBoxes')"
          />
        </q-card-section>
        <q-list dense separator class="msg-list">
          <q-item v-for="(m, i) in mailbox.received" :key="i">
            <q-item-section>
              <q-item-label>{{ m.text }}</q-item-label>
              <q-item-label caption>{{ $t('mailbox.boxN', { n: m.box + 1 }) }} · {{ m.t.toLocaleTimeString() }}</q-item-label>
            </q-item-section>
          </q-item>
          <q-item v-if="!mailbox.received.length">
            <q-item-section class="text-grey">{{ $t('mailbox.nothing') }}</q-item-section>
          </q-item>
        </q-list>
      </q-card>
    </div>
  </div>
</template>

<script setup>
import ConnectPrompt from '@/components/ConnectPrompt.vue';
import { ref } from 'vue';
import { useConnectionStore } from '../../stores/connection.js';
import { useMailboxStore } from '../../stores/mailbox.js';

const conn = useConnectionStore();
const mailbox = useMailboxStore();
const inbox = ref(0);
const text = ref('');
const quick = ['go', 'stop', 'left', 'right', '1', '0'];

const inboxOptions = Array.from({ length: 10 }, (_, i) => ({ value: i, label: String(i + 1) }));
const outboxOptions = Array.from({ length: 10 }, (_, i) => ({ value: i + 10, label: String(i + 11) }));

function send() {
  if (!text.value) return;
  mailbox.send(inbox.value, text.value);
  text.value = '';
}
</script>

<style scoped>
.msg-list {
  max-height: 300px;
  overflow-y: auto;
}
</style>
