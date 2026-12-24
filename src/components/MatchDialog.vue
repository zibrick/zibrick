<template>
  <!-- competition mode: a big round timer for a projector or the judge's laptop, and a score table -->
  <q-dialog v-model="model" maximized transition-show="fade" transition-hide="fade" @hide="match.close()">
    <q-card class="match bg-page column no-wrap" :class="'phase-' + match.phase" tabindex="0" @keydown="onKey">
      <q-bar class="bg-transparent q-pt-sm">
        <q-icon name="timer" />
        <div class="text-subtitle1 q-ml-sm">{{ $t('match.title') }}</div>
        <q-space />
        <q-btn v-if="canFullscreen" flat round dense :icon="$q.fullscreen.isActive ? 'fullscreen_exit' : 'fullscreen'" :aria-label="$t('app.fullscreen')" @click="$q.fullscreen.toggle().catch(() => {})" />
        <q-btn flat round dense icon="close" :aria-label="$t('common.close')" v-close-popup />
      </q-bar>

      <div class="col row no-wrap match-body">
        <div class="col column items-center justify-center q-pa-md">
          <div class="clock text-mono" :aria-live="match.phase === 'countdown' ? 'assertive' : 'off'">
            {{ match.phase === 'countdown' ? countdown : clock(match.remaining) }}
          </div>
          <div class="state text-h5">{{ $t('match.phase_' + match.phase) }}</div>
          <q-linear-progress :value="progress" class="bar q-mt-md" :color="match.remaining <= 10000 && match.phase === 'running' ? 'negative' : 'primary'" size="10px" rounded />

          <div class="row q-gutter-md q-mt-lg justify-center">
            <q-btn v-if="match.phase !== 'running' && match.phase !== 'countdown'" color="positive" unelevated size="xl" icon="play_arrow" :label="$t(match.phase === 'paused' ? 'match.resume' : 'match.start')" @click="match.start()" />
            <q-btn v-if="match.phase === 'running'" color="warning" text-color="dark" unelevated size="xl" icon="pause" :label="$t('match.pause')" @click="match.pause()" />
            <q-btn v-if="match.phase !== 'idle'" outline size="xl" icon="restart_alt" :label="$t('match.reset')" @click="match.reset()" />
          </div>
          <div class="text-caption text-grey q-mt-sm">{{ $t('match.keys') }}</div>

          <div v-if="match.phase === 'idle' || match.phase === 'over'" class="column items-center q-mt-lg q-gutter-sm">
            <q-btn-toggle v-model="match.settings.duration" :options="durations" unelevated toggle-color="primary" no-caps class="durations" />
            <q-toggle v-model="match.settings.countdown" :label="$t('match.countdown')" />
            <q-toggle v-model="match.settings.lockOutside" :label="$t('match.lockOutside')">
              <q-tooltip>{{ $t('match.lockOutsideHint') }}</q-tooltip>
            </q-toggle>
          </div>
        </div>

        <!-- score table -->
        <div class="scores q-pa-md column no-wrap">
          <div class="text-h6 q-mb-sm">{{ $t('match.scores') }}</div>
          <q-list separator class="col scroll">
            <q-item v-for="(team, place) in match.ranking" :key="team.i">
              <q-item-section avatar class="place text-mono">{{ team.best == null ? '–' : place + 1 }}</q-item-section>
              <q-item-section>
                <q-item-label class="text-weight-bold">{{ team.name }}</q-item-label>
                <q-item-label caption>
                  <span v-for="(s, k) in team.scores" :key="k" class="score-chip" :class="{ best: s === team.best }">
                    {{ s }}<q-btn flat round dense size="xs" icon="close" :aria-label="$t('match.removeScore')" @click="match.removeScore(team.i, k)" />
                  </span>
                </q-item-label>
              </q-item-section>
              <q-item-section side>
                <div class="row no-wrap items-center q-gutter-xs">
                  <q-input v-model.number="entry[team.i]" type="number" dense outlined class="score-input" :placeholder="$t('match.points')" @keydown.enter.stop="add(team.i)" />
                  <q-btn flat round dense icon="add" :aria-label="$t('match.addScore')" @click="add(team.i)" />
                  <q-btn flat round dense icon="delete" :aria-label="$t('match.removeTeam')" @click="match.removeTeam(team.i)" />
                </div>
              </q-item-section>
            </q-item>
          </q-list>
          <q-input v-model="newTeam" dense outlined class="q-mt-sm" :placeholder="$t('match.teamName')" @keydown.enter.stop="addTeam">
            <template #append><q-btn flat round dense icon="group_add" :aria-label="$t('match.addTeam')" @click="addTeam" /></template>
          </q-input>
        </div>
      </div>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref, reactive, computed } from 'vue';
import { useMatchStore, clock, DURATIONS } from '@/stores/match.js';

const model = defineModel({ type: Boolean });
const match = useMatchStore();
const canFullscreen = !!document.documentElement.requestFullscreen;
// rounds of the big competitions: FIRST LEGO League 2:30, WRO RoboMission 2:00
const LEAGUE = { 120: 'WRO', 150: 'FLL' };
const durations = DURATIONS.map((s) => ({ label: LEAGUE[s] ? `${clock(s * 1000)} · ${LEAGUE[s]}` : clock(s * 1000), value: s }));
const progress = computed(() => match.remaining / (match.settings.duration * 1000));
// the countdown shows 3, 2, 1 (remaining here counts down to the start)
const countdown = computed(() => Math.max(1, Math.ceil(match.remaining / 1000)));

const newTeam = ref('');
const entry = reactive({});
function addTeam() {
  match.addTeam(newTeam.value);
  newTeam.value = '';
}
function add(i) {
  if (entry[i] === '' || entry[i] == null) return;
  match.addScore(i, entry[i]);
  entry[i] = '';
}

// space: start / pause; R: reset (not while typing a name or points)
function onKey(e) {
  if (e.target.closest('input') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (match.phase === 'running') match.pause();
    else if (match.phase !== 'countdown') match.start();
  } else if (e.code === 'KeyR') match.reset(); // the R key in any keyboard layout
}
</script>

<style scoped>
/* six round lengths: wrap on a phone instead of running off the screen */
.durations {
  flex-wrap: wrap;
  justify-content: center;
  max-width: 100%;
}
.match:focus {
  outline: none;
}
.match-body {
  min-height: 0;
}
.clock {
  font-size: min(30vw, 42vh);
  line-height: 1;
  font-weight: 700;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}
.phase-countdown .clock,
.phase-over .clock {
  color: var(--q-primary);
}
.phase-running .clock {
  text-shadow: 0 0 24px color-mix(in srgb, var(--q-primary) 45%, transparent);
}
.state {
  font-family: Tektur, sans-serif;
  text-transform: uppercase;
  letter-spacing: 0.15em;
  opacity: 0.8;
}
.bar {
  width: min(720px, 80%);
}
.scores {
  width: min(380px, 40vw);
  border-left: 1px solid rgba(128, 128, 128, 0.25);
}
.place {
  font-size: 1.6em;
  min-width: 36px;
}
.score-chip {
  display: inline-flex;
  align-items: center;
  margin-right: 6px;
}
.score-chip.best {
  color: var(--q-primary);
  font-weight: 700;
}
.score-input {
  width: 90px;
}
@media (max-width: 760px) {
  .match-body {
    flex-direction: column;
    overflow-y: auto;
  }
  .scores {
    width: auto;
    border-left: none;
    border-top: 1px solid rgba(128, 128, 128, 0.25);
  }
  .clock {
    font-size: 26vw;
  }
}
</style>
