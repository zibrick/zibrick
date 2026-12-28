<template>
  <!-- the very first start: three big ways in (a robot, no robot, a teacher), then never again -->
  <q-dialog v-model="model" :maximized="$q.screen.lt.sm" persistent>
    <q-card class="first-run column no-wrap" :class="{ 'safe-area-dialog': $q.screen.lt.sm }">
      <q-card-section class="col column justify-center q-gutter-md">
        <div class="text-center">
          <div class="text-h5">{{ $t('first.hello') }}</div>
          <div class="text-grey q-mt-xs">{{ $t('first.start') }}</div>
        </div>

        <template v-if="!teacher">
          <button type="button" class="way" @click="robot">
            <q-icon name="smart_toy" size="40px" />
            <span><b>{{ $t('first.robot') }}</b><small>{{ $t('first.robotHint') }}</small></span>
          </button>
          <button type="button" class="way" @click="sim">
            <q-icon name="sports_esports" size="40px" />
            <span><b>{{ $t('first.sim') }}</b><small>{{ $t('first.simHint') }}</small></span>
          </button>
          <button type="button" class="way" @click="teacher = true">
            <q-icon name="school" size="40px" />
            <span><b>{{ $t('first.teacher') }}</b><small>{{ $t('first.teacherHint') }}</small></span>
          </button>
        </template>

        <template v-else>
          <button type="button" class="way" @click="done('profiles')">
            <q-icon name="group" size="36px" />
            <span><b>{{ $t('first.profiles') }}</b><small>{{ $t('first.profilesHint') }}</small></span>
          </button>
          <button type="button" class="way" @click="done('kid')">
            <q-icon name="lock" size="36px" />
            <span><b>{{ $t('kid.mode') }}</b><small>{{ $t('first.kidHint') }}</small></span>
          </button>
          <button type="button" class="way" @click="done('task')">
            <q-icon name="qr_code_2" size="36px" />
            <span><b>{{ $t('first.task') }}</b><small>{{ $t('first.taskHint') }}</small></span>
          </button>
          <button type="button" class="way" @click="done('match')">
            <q-icon name="timer" size="36px" />
            <span><b>{{ $t('first.match') }}</b><small>{{ $t('first.matchHint') }}</small></span>
          </button>
          <q-btn flat no-caps icon="arrow_back" :label="$t('wizard.back')" @click="teacher = false" />
        </template>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useConnectionStore } from '@/stores/connection.js';
import { useConnectWizard } from '@/stores/connectWizard.js';

const model = defineModel({ type: Boolean });
// what the layout opens for the teacher: 'profiles' | 'kid' | 'task' | 'match'
const emit = defineEmits(['open']);
const router = useRouter();
const conn = useConnectionStore();
const wizard = useConnectWizard();
const teacher = ref(false);

function robot() {
  model.value = false;
  wizard.show(1);
}
async function sim() {
  model.value = false;
  await router.push('/drive');
  conn.connect('sim').catch(() => {});
}
function done(what) {
  model.value = false;
  emit('open', what);
}
</script>

<style scoped>
.first-run {
  width: 480px;
  max-width: 100vw;
}
.way {
  display: flex;
  align-items: center;
  gap: 16px;
  width: 100%;
  min-height: 84px;
  padding: 12px 16px;
  border: 1px solid var(--line-strong);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  clip-path: var(--chamfer-sm);
}
.way .q-icon {
  color: var(--q-primary);
  flex: none;
}
.way span {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.way b {
  font-size: 1.05rem;
}
.way small {
  font-size: 0.8rem;
  opacity: 0.75;
}
.way:hover,
.way:focus-visible {
  border-color: var(--q-primary);
  outline: none;
}
.way:active {
  background: color-mix(in srgb, var(--q-primary) 12%, transparent);
}
</style>
