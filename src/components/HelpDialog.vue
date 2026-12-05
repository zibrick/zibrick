<template>
  <q-dialog v-model="model" :maximized="$q.screen.xs">
    <q-card style="max-width: 680px" :class="{ 'safe-area-dialog': $q.screen.xs }">
      <q-card-section class="text-h6">{{ $t(isMi ? 'help.titleMi' : 'help.title') }}</q-card-section>
      <q-card-section class="q-pt-none help">
        <!-- Xiaomi Mi Robot Builder: Bluetooth LE, no pairing -->
        <template v-if="isMi">
          <p v-html="$t('help.platformsMi')" />
          <ol>
            <li v-html="$t('help.mi1')" />
            <li v-html="$t('help.mi2')" />
            <li v-html="$t('help.mi3')" />
          </ol>
          <p v-html="$t('help.miExperimental')" />
        </template>
        <template v-else>
        <p v-html="$t('help.platforms')" />

        <div class="text-subtitle1">Bluetooth</div>
        <ol>
          <li v-html="$t('help.bt1')" />
          <li v-html="$t('help.bt2')" />
          <li v-html="$t('help.bt3')" />
        </ol>
        <p v-html="$t('help.rfcomm')" />
        <pre>sudo rfcomm bind 0 00:16:53:XX:XX:XX 1
sudo usermod -aG dialout $USER   # {{ $t('help.relogin') }}</pre>

        <div class="text-subtitle1">USB</div>
        <p>{{ $t('help.usb') }}</p>
        <pre>echo 'SUBSYSTEM=="usb", ATTRS{idVendor}=="0694", ATTRS{idProduct}=="0002", MODE="0666"' | \
  sudo tee /etc/udev/rules.d/70-lego-nxt.rules
sudo udevadm control --reload-rules</pre>
        <p>{{ $t('help.windows') }}</p>
        </template>

        <div class="text-subtitle1">{{ $t('help.mobileTitle') }}</div>
        <ul>
          <li>{{ $t('help.mobile1') }}</li>
          <li>{{ $t('help.mobile2') }}</li>
          <li>{{ $t('help.mobile3') }}</li>
        </ul>

        <div class="text-subtitle1">{{ $t('help.controlsTitle') }}</div>
        <ul>
          <li>{{ $t('help.controls1') }}</li>
          <li>{{ $t('help.controls2') }}</li>
          <li>{{ $t('help.controls3') }}</li>
        </ul>
        <p class="text-caption text-grey">
          {{ $t('help.footer') }}
        </p>
      </q-card-section>
      <q-card-actions align="right">
        <q-btn v-close-popup flat :label="$t('help.ok')" color="primary" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed } from 'vue';
import { useConnectionStore } from '@/stores/connection.js';

const model = defineModel({ type: Boolean });
const conn = useConnectionStore();
const isMi = computed(() => conn.brick.id === 'mirobot');
</script>

<style scoped>
.help pre {
  background: rgba(128, 128, 128, 0.15);
  padding: 8px;
  border-radius: 4px;
  font-size: 12px;
  white-space: pre-wrap;
}
</style>
