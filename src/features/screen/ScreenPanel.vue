<template>
  <!-- the brick's screen live, its buttons from here (NXT, EV3) -->
  <ConnectPrompt v-if="!conn.connected" />
  <div v-else class="row justify-center">
    <div class="col-12" style="max-width: 640px">
      <BrickScreenCard auto />
    </div>
  </div>
</template>

<script setup>
import { useConnectionStore } from '@/stores/connection.js';
import ConnectPrompt from '@/components/ConnectPrompt.vue';
import BrickScreenCard from '@/components/BrickScreenCard.vue';

const conn = useConnectionStore();
</script>
