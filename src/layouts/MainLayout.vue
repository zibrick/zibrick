<template>
  <q-layout view="hHh lpR fFf" :style="{ '--app-chrome': chromeHeight + 'px' }">
    <q-header class="app-header">
      <q-toolbar class="q-px-sm app-toolbar">
        <!-- the logo: a lightning bolt built from bricks; same shape as the icons (scripts/make-icons.mjs) -->
        <svg class="app-logo" :viewBox="LOGO_VIEWBOX" aria-hidden="true" fill="currentColor" v-html="logoMarkup"></svg>
        <q-toolbar-title class="gt-xs app-title">ZiBrick</q-toolbar-title>
        <q-space class="lt-sm" />

        <span v-if="conn.connected" class="hud-tag gt-sm"><span class="hud-dot"></span>{{ conn.device?.name ?? tr(conn.brick.title) }}</span>
        <!-- a battery per connected robot; on a phone with several robots they move onto the robot chips (RobotChips) -->
        <button
          v-for="b in batteries"
          :key="b.slot"
          type="button"
          class="hud-tag hud-battery cursor-pointer"
          :class="['text-' + b.battery.color, { 'gt-xs': fleet.many }]"
          :aria-label="(fleet.many ? $t('fleet.robotN', { n: b.slot }) + ', ' : '') + $t('battery.title') + ': ' + b.battery.text"
          @click="openBattery(b.slot)"
        >
          <span v-if="fleet.many" class="hud-robot" :style="{ color: b.color }">{{ b.slot }}</span>
          <q-icon :name="b.battery.icon" size="16px" />
          {{ b.battery.short }}
        </button>
        <span v-if="!fleet.connectedSlots.length" class="hud-tag hud-off gt-xs"><q-icon name="link_off" size="16px" />{{ $t('common.notConnected') }}</span>
        <q-icon v-if="!online" name="cloud_off" size="sm" class="q-mx-xs">
          <q-tooltip>{{ $t('pwa.offline') }}</q-tooltip>
        </q-icon>

 <q-chip v-if="match.active && !matchOpen" clickable color="primary" text-color="dark" icon="timer" class="text-mono" @click="matchOpen = true">{{ match.phase === 'countdown' ? '…' : clock(match.remaining) }}</q-chip>
        <q-btn flat round icon="emergency" :aria-label="$t('app.stopAll')" :disable="!fleet.connectedSlots.length" @click="fleet.stopAll()">
          <q-tooltip>{{ $t('app.stopAll') }}</q-tooltip>
        </q-btn>
        <!-- one robot: how its link is (several robots: their chips show it) -->
        <span v-if="!fleet.many && connState" class="conn-dot q-mr-xs" :class="connState" role="status" :aria-label="$t(CONN_STATE_LABEL[connState])">
          <q-tooltip>{{ $t(CONN_STATE_LABEL[connState]) }}</q-tooltip>
        </span>
        <RobotChips class="q-mr-xs" @battery="openBattery" />
        <ConnectButton />
        <KidLock v-if="kid.on" />
        <q-btn v-else flat round icon="more_vert" :aria-label="$t('app.menu')">
          <q-menu auto-close>
            <q-list style="min-width: 200px">
              <q-item-label header class="q-pb-xs">{{ $t('app.accent') }}</q-item-label>
              <div class="accent-row q-px-md q-pb-sm">
                <button
                  v-for="id in theme.accents"
                  :key="id"
                  type="button"
                  class="accent-swatch"
                  :class="{ active: theme.settings.accent === id }"
                  :style="{ background: theme.dark ? ACCENTS[id].dark : ACCENTS[id].light }"
                  :aria-label="$t('app.accent_' + id)"
                  :aria-pressed="theme.settings.accent === id"
                  @click.stop="theme.setAccent(id)"
                ></button>
              </div>
              <q-item clickable @click="toggleDark">
                <q-item-section avatar><q-icon :name="$q.dark.isActive ? 'light_mode' : 'dark_mode'" /></q-item-section>
                <q-item-section>{{ $q.dark.isActive ? $t('app.lightTheme') : $t('app.darkTheme') }}</q-item-section>
              </q-item>
              <q-item v-if="canVibrate" clickable @click="toggleHaptics">
                <q-item-section avatar><q-icon :name="haptics ? 'vibration' : 'mobile_off'" /></q-item-section>
                <q-item-section>{{ $t('app.vibration') }}</q-item-section>
                <q-item-section side><q-toggle :model-value="haptics" dense tabindex="-1" class="no-pointer-events" /></q-item-section>
              </q-item>
              <q-item v-if="canFullscreen" clickable @click="toggleFullscreen">
                <q-item-section avatar><q-icon :name="$q.fullscreen.isActive ? 'fullscreen_exit' : 'fullscreen'" /></q-item-section>
                <q-item-section>{{ $q.fullscreen.isActive ? $t('app.exitFullscreen') : $t('app.fullscreen') }}</q-item-section>
              </q-item>
              <q-item clickable @click="enterKid">
                <q-item-section avatar><q-icon name="child_care" /></q-item-section>
                <q-item-section>{{ $t('kid.mode') }}</q-item-section>
              </q-item>
              <q-item v-if="install.available" clickable @click="install.prompt()">
                <q-item-section avatar><q-icon name="install_mobile" /></q-item-section>
                <q-item-section>{{ $t('app.install') }}</q-item-section>
              </q-item>
              <q-item clickable @click="paletteOpen = true">
                <q-item-section avatar><q-icon name="search" /></q-item-section>
                <q-item-section>{{ $t('cmd.title') }}</q-item-section>
                <q-item-section side><kbd class="text-mono">{{ isMac ? '⌘K' : 'Ctrl+K' }}</kbd></q-item-section>
              </q-item>
              <q-item v-if="profiles.available" clickable @click="profilesOpen = true">
                <q-item-section avatar><q-icon name="account_circle" /></q-item-section>
                <q-item-section>
                  <q-item-label>{{ $t('profiles.title') }}</q-item-label>
                  <q-item-label caption class="ellipsis" style="max-width: 180px">{{ profiles.current?.name }}</q-item-label>
                </q-item-section>
              </q-item>
              <q-item clickable @click="matchOpen = true">
                <q-item-section avatar><q-icon name="timer" /></q-item-section>
                <q-item-section>{{ $t('match.title') }}</q-item-section>
              </q-item>
              <q-item clickable @click="wizard.show()">
                <q-item-section avatar><q-icon name="cable" /></q-item-section>
                <q-item-section>{{ $t('wiring.open') }}</q-item-section>
              </q-item>
              <q-item clickable tag="a" :href="DISCUSSIONS_URL" target="_blank">
                <q-item-section avatar><q-icon name="forum" /></q-item-section>
                <q-item-section>{{ $t('app.discussions') }}</q-item-section>
              </q-item>
              <q-item clickable tag="a" :href="ISSUES_URL" target="_blank">
                <q-item-section avatar><q-icon name="bug_report" /></q-item-section>
                <q-item-section>{{ $t('app.report') }}</q-item-section>
              </q-item>
              <q-item clickable tag="a" :href="privacyUrl($i18n.locale)" target="_blank">
                <q-item-section avatar><q-icon name="privacy_tip" /></q-item-section>
                <q-item-section>{{ $t('app.privacy') }}</q-item-section>
              </q-item>
              <q-item v-if="consent.asks" clickable @click="consent.reopen()">
                <q-item-section avatar><q-icon name="cookie" /></q-item-section>
                <q-item-section>{{ $t('consent.settings') }}</q-item-section>
              </q-item>
              <q-item clickable @click="news.open = true">
                <q-item-section avatar><q-icon name="auto_awesome" /></q-item-section>
                <q-item-section>{{ $t('news.menu') }}</q-item-section>
              </q-item>
              <q-item clickable @click="help = true">
                <q-item-section avatar><q-icon name="help_outline" /></q-item-section>
                <q-item-section>{{ $t('app.howToConnect') }}</q-item-section>
              </q-item>
              <q-item clickable @click="diag = true">
                <q-item-section avatar><q-icon name="network_check" /></q-item-section>
                <q-item-section>{{ $t('diag.title') }}</q-item-section>
              </q-item>
              <q-separator />
              <q-item-label header class="q-py-sm">{{ $t('app.language') }}</q-item-label>
              <q-item v-for="(l, code) in LANGUAGES" :key="code" clickable dense @click="setLanguage(code)">
                <q-item-section avatar><q-icon :name="$i18n.locale === code ? 'radio_button_checked' : 'radio_button_unchecked'" size="xs" /></q-item-section>
                <q-item-section>{{ l.name }}</q-item-section>
              </q-item>
              <q-item clickable dense @click="translating = true">
                <q-item-section avatar><q-icon name="translate" size="xs" /></q-item-section>
                <q-item-section>{{ $t('translate.title') }}</q-item-section>
              </q-item>
              <q-separator />
              <q-item-label caption class="q-px-md q-py-sm text-grey">ZiBrick {{ version }}</q-item-label>
            </q-list>
          </q-menu>
        </q-btn>
      </q-toolbar>

      <q-tabs v-if="!mobile" dense align="left" outside-arrows inline-label class="neon-tabs" indicator-color="transparent">
        <q-route-tab v-for="f in visibleFeatures" :key="f.id" :to="'/' + f.id" :icon="f.icon" :label="$t(f.title)" no-caps />
      </q-tabs>
    </q-header>

    <!-- phones & tablets: bottom navigation, reachable with a thumb -->
    <q-footer v-if="mobile" class="bottom-nav">
      <!-- explicit model: with the extra "More" tab QTabs doesn't pick the route tab itself -->
      <q-tabs :model-value="isSecondary ? '__more' : tab" dense no-caps active-color="primary" indicator-color="primary" class="full-width">
        <q-route-tab v-for="f in primaryFeatures" :key="f.id" :name="f.id" :to="'/' + f.id" :icon="f.icon" :label="$t(f.title)" class="nav-tab" />
        <q-tab v-if="secondaryFeatures.length" name="__more" icon="apps" :label="$t('app.more')" class="nav-tab" @click.stop="moreOpen = true" />
      </q-tabs>
    </q-footer>
    <q-dialog v-model="moreOpen" position="bottom">
      <q-card class="full-width">
        <q-list>
          <q-item v-for="f in secondaryFeatures" :key="f.id" v-close-popup clickable :to="'/' + f.id" active-class="text-primary">
            <q-item-section avatar><q-icon :name="f.icon" /></q-item-section>
            <q-item-section>{{ $t(f.title) }}</q-item-section>
          </q-item>
        </q-list>
      </q-card>
    </q-dialog>

    <q-page-container>
      <q-page :class="$q.screen.xs ? 'q-pa-sm' : 'q-pa-md'">
        <template v-if="!bannerClosed">
          <q-banner v-if="isApple && !conn.support.real" class="bg-warning q-mb-md" rounded dense>
            {{ $t(conn.brick.transports.ble ? 'app.bannerIosBle' : 'app.bannerIos') }}
            <template #action>
              <q-btn flat no-caps icon="open_in_new" :label="$t('app.getBluefy')" :href="BLUEFY_URL" target="_blank" rel="noopener" />
              <q-btn flat round dense icon="close" :aria-label="$t('common.close')" @click="closeBanner" />
            </template>
          </q-banner>
          <q-banner v-else-if="!conn.support.real" class="bg-negative text-white q-mb-md" rounded dense>
            {{ $t('app.bannerUnsupported') }}
            <template #action><q-btn flat round dense icon="close" :aria-label="$t('common.close')" @click="closeBanner" /></template>
          </q-banner>
          <q-banner v-else-if="!conn.support.secure" class="bg-warning q-mb-md" rounded dense>
            {{ $t('app.bannerInsecure') }}
            <template #action><q-btn flat round dense icon="close" :aria-label="$t('common.close')" @click="closeBanner" /></template>
          </q-banner>
        </template>

        <div :class="current?.wide ? '' : 'page-narrow'">
          <!-- remount on language change: Blockly and other non-reactive texts are rebuilt -->
          <router-view :key="$i18n.locale" />
        </div>
      </q-page>
    </q-page-container>

    <ConnectWizard />
    <FirstRun v-model="firstOpen" @open="firstRunOpen" />
    <WhatsNew />
    <HelpDialog v-model="help" @check="(help = false), (diag = true)" />
    <ConnectionCheck v-model="diag" @help="(diag = false), (help = true)" />
    <TranslationDialog v-model="translating" />
    <BatteryDialog v-model="batteryOpen" :robot="batteryRobot" />
    <MatchDialog v-model="matchOpen" />
    <ProfilesDialog v-if="profiles.available" v-model="profilesOpen" />
    <CommandPalette v-if="!kid.on" v-model="paletteOpen" :extra="appCommands" />
    <CookieBanner v-if="!help && !firstOpen && !wizardOpen" />
    <WiringWizard />
    <BigAlert />
    <ConnectProgress />
  </q-layout>
</template>

<script setup>
import { useSimFieldStore, FIELD_PARAM } from '@/stores/simField.js';
import { useDualSenseStore } from '@/stores/dualsense.js';
import { listenIncoming } from '@/lib/incoming.js';
import { ref, computed, watch, onMounted } from 'vue';
import { LOGO_VIEWBOX, logoMarkup as logo } from '@/lib/logo.js';
// holes and gaps in the header colour
const logoMarkup = logo({ bg: 'var(--header-bg)' });
// the browser warnings at the top: closed until the tab is reopened
const bannerClosed = ref(sessionStorage.getItem('webnxt.bannerClosed') === '1');
function closeBanner() {
  bannerClosed.value = true;
  sessionStorage.setItem('webnxt.bannerClosed', '1');
}
import { useQuasar } from 'quasar';
import { useRoute, useRouter } from 'vue-router';
import { features, featuresFor } from '@/features/index.js';
import { LANGUAGES, setLanguage, tr, t, locale } from '@/i18n/index.js';
import { useConnectionStore } from '@/stores/connection.js';
import { persistedReactive } from '@/composables/persisted.js';
import { useInputSources } from '@/composables/useInputSources.js';
import { useWakeLock } from '@/composables/useWakeLock.js';
import { useInstallPrompt } from '@/composables/useInstallPrompt.js';
import { useOnline } from '@/composables/useOnline.js';
import ConnectButton from '@/components/ConnectButton.vue';
import RobotChips from '@/components/RobotChips.vue';
import { useFleetStore, ROBOT_COLORS } from '@/stores/fleet.js';
import HelpDialog from '@/components/HelpDialog.vue';
import ConnectWizard from '@/components/ConnectWizard.vue';
import FirstRun from '@/components/FirstRun.vue';
import WhatsNew from '@/components/WhatsNew.vue';
import { useNewsStore } from '@/stores/news.js';
import { useConnectWizard } from '@/stores/connectWizard.js';
import { sendToBlocks } from '@/lib/commandBus.js';
import ConnectionCheck from '@/components/ConnectionCheck.vue';
import TranslationDialog from '@/components/TranslationDialog.vue';
import MatchDialog from '@/components/MatchDialog.vue';
import ProfilesDialog from '@/components/ProfilesDialog.vue';
import { useProfilesStore } from '@/stores/profiles.js';
import BatteryDialog from '@/components/BatteryDialog.vue';
import KidLock from '@/components/KidLock.vue';
import BigAlert from '@/components/BigAlert.vue';
import ConnectProgress from '@/components/ConnectProgress.vue';
import { useKidStore, KID_TABS } from '@/stores/kid.js';
import CommandPalette from '@/components/CommandPalette.vue';
import { useMatchStore, clock } from '@/stores/match.js';
import CookieBanner from '@/components/CookieBanner.vue';
import { useConsent } from '@/composables/useConsent.js';
import WiringWizard from '@/components/WiringWizard.vue';
import { useWiringWizard } from '@/composables/useWiringWizard.js';
import { ISSUES_URL, DISCUSSIONS_URL, BLUEFY_URL, privacyUrl } from '@/lib/project.js';
import { ACCENTS } from '@/lib/theme.js';
import { haptic, hapticsOn, setHaptics, phoneVibrates } from '@/lib/haptics.js';
import { gamepadName } from '@/composables/useInputSources.js';
import { useThemeStore } from '@/stores/theme.js';

const $q = useQuasar();
useSimFieldStore(); // the profile's own simulator field goes on the field
useDualSenseStore(); // a DualSense allowed before opens by itself (light, rumble, triggers)
const conn = useConnectionStore();
useInputSources(); // global keyboard / gamepad / tilt driving
useWakeLock(() => conn.connected); // keep the phone screen on while driving
const install = useInstallPrompt();

const online = useOnline();
// programs and settings are saved in the browser: ask it not to clear them when disk space runs low
// (granted silently for installed apps and often-used sites)
navigator.storage?.persist?.().catch(() => {});
// eslint-disable-next-line no-undef -- replaced at build time (quasar.config.js)
const version = __APP_VERSION__;
const wizard = useWiringWizard();
const consent = useConsent();
const ui = persistedReactive('ui', { helpShown: false });
const theme = useThemeStore();
const toggleDark = theme.toggleDark;
const batteryOpen = ref(false);
// vibration: the phone (Android) or a gamepad that can rumble; no switch where nothing can vibrate
const haptics = ref(hapticsOn());
const canVibrate = computed(() => phoneVibrates || !!gamepadName.value);
function toggleHaptics() {
  haptics.value = !haptics.value;
  setHaptics(haptics.value);
  haptic('press');
}
const kid = useKidStore();
function enterKid() {
  $q.dialog({ title: t('kid.mode'), message: t('kid.enterText'), cancel: { flat: true, label: t('common.cancel') }, ok: { label: t('kid.turnOn'), unelevated: true } }).onOk(() => {
    kid.enter();
    router.push('/' + visibleFeatures.value[0].id);
  });
}
const route = useRoute();
const router = useRouter();
const tab = computed(() => route.meta.feature);
const current = computed(() => features.find((f) => f.id === tab.value));
// only the tabs the selected brick model supports
// kids mode keeps only driving, tile programs and the brick
const visibleFeatures = computed(() => featuresFor(conn.can).filter((f) => !kid.on || KID_TABS.includes(f.id)));
// on a tab the model can't use (another model chosen, old link): go to the first one it can
watch(
  [tab, visibleFeatures],
  ([id, list]) => id && !list.some((f) => f.id === id) && router.replace('/' + list[0].id),
  { immediate: true },
);
// zibrick.app/#/drive?sim — links from the site: connect the simulator right away
// zibrick.app/#/blocks?share=… — a program shared as a link (lib/share.js): kept until the
// Programs tab opens (it may be hidden for the selected model), which asks to add it
// (also a link pasted into the address bar while the app is open)
router.isReady().then(() =>
  watch(
    () => route.query.share,
    async (code) => {
      if (typeof code !== 'string' || !code) return;
      sessionStorage.setItem('webnxt.pendingShare', code);
      // after the address changes: a route change closes open dialogs
      await router.replace({ query: {} });
      window.dispatchEvent(new Event('zibrick-share')); // the Programs tab may be open already
    },
    { immediate: true },
  ),
);
// programs from outside: Android's "Share → ZiBrick", a file opened with the installed app (lib/incoming.js)
router.isReady().then(() =>
  listenIncoming({
    openTab: () => visibleFeatures.value.some((f) => f.id === 'blocks') && router.push('/blocks'),
    onShareCode: (code) => {
      sessionStorage.setItem('webnxt.pendingShare', code);
      window.dispatchEvent(new Event('zibrick-share'));
      if (visibleFeatures.value.some((f) => f.id === 'blocks')) router.push('/blocks');
    },
  }),
);
// zibrick.app/#/drive?sim=ev3 — the same with that model (kit pages of the site)
// zibrick.app/#/drive?sim&field=… — a simulator field shared as a link (stores/simField.js)
router.isReady().then(async () => {
  if (!('sim' in route.query)) return;
  const model = route.query.sim;
  const fieldCode = route.query[FIELD_PARAM];
  router.replace({ query: {} });
  if (typeof fieldCode === 'string' && fieldCode) {
    useSimFieldStore()
      .fromCode(fieldCode)
      .then((f) => {
        useSimFieldStore().set(f);
        $q.notify({ type: 'positive', message: t('field.opened') });
      })
      .catch(() => $q.notify({ type: 'negative', message: t('field.badLink') }));
  }
  if (typeof model === 'string' && model && model !== conn.settings.model) await conn.setModel(model);
  if (!conn.connected && conn.brick.transports.sim) conn.connect('sim').catch(() => {});
});
// the splash screen (index.html) fades out once the layout is on screen
onMounted(() => window.zibrickSplash?.hide());
// reopen the last tab next time (see router/routes.js)
watch(tab, (id) => id && localStorage.setItem('webnxt.lastTab', id), { immediate: true });

// < 1024 px: phones and tablets in portrait get the bottom navigation
const mobile = computed(() => $q.screen.lt.md);
// kids mode: its three tabs all fit, without "More"
const primaryFeatures = computed(() => (kid.on ? visibleFeatures.value : visibleFeatures.value.filter((f) => f.primary).slice(0, $q.screen.xs ? 4 : 5)));
const secondaryFeatures = computed(() => visibleFeatures.value.filter((f) => !primaryFeatures.value.includes(f)));
const isSecondary = computed(() => secondaryFeatures.value.some((f) => f.id === tab.value));
const moreOpen = ref(false);
// header + nav + page padding; panels that fill the screen use var(--app-chrome)
const chromeHeight = computed(() => (mobile.value ? 50 + 58 + ($q.screen.xs ? 16 : 32) : 50 + 36 + 32));

// the first start: three ways in (components/FirstRun.vue) instead of the help, unless a link
// brought the user somewhere (a kit page's simulator, a shared program, a file)
const firstRun = !ui.helpShown;
const cameByLink = /[?&](sim|share|field)\b|shared/.test(location.hash + location.search);
const firstOpen = ref(firstRun && !cameByLink && !kid.on);
const help = ref(false);
const diag = ref(false); // "check the connection" (components/ConnectionCheck.vue)
const translating = ref(false);
if (firstRun) ui.helpShown = true;
// after an update: what's new, once (components/WhatsNew.vue; not for kids, not over a link)
const news = useNewsStore();
const wizardOpen = computed(() => useConnectWizard().open);
if (news.start(firstRun) && !kid.on && !cameByLink) setTimeout(() => (news.open = true), 1900);
function firstRunOpen(what) {
  if (what === 'profiles') profilesOpen.value = true;
  else if (what === 'kid') enterKid();
  else if (what === 'match') matchOpen.value = true;
  else if (what === 'task') {
    router.push('/blocks');
    sendToBlocks('share');
  }
}


const canFullscreen = !!document.documentElement.requestFullscreen;
const match = useMatchStore();
const matchOpen = ref(false);
const profiles = useProfilesStore();
const fleet = useFleetStore();
const batteryRobot = ref(1);
// the link of robot 1: looking for it, connected, or dropped by itself
const CONN_STATE_LABEL = { connecting: 'conn.connecting', connected: 'conn.connected', lost: 'alert.lost' };
const connState = computed(() => (conn.status === 'connecting' ? 'connecting' : conn.connected ? 'connected' : conn.lost ? 'lost' : null));
function openBattery(slot) {
  batteryRobot.value = slot;
  batteryOpen.value = true;
}
const batteries = computed(() =>
  fleet.connectedSlots
    .map((slot) => ({ slot, color: ROBOT_COLORS[slot], battery: fleet.conn(slot).battery }))
    .filter((b) => b.battery),
);
const profilesOpen = ref(false);
const paletteOpen = ref(false);
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
// the command palette's app commands: the same things as the ⋮ menu
const appCommands = computed(() => {
  const g = tr('cmd.g_app');
  const list = [
    { id: 'match', title: tr('match.title'), icon: 'timer', group: g, keywords: 'timer таймер', run: () => (matchOpen.value = true) },
    ...(profiles.available
      ? [
          { id: 'profiles', title: tr('profiles.title'), icon: 'account_circle', group: g, keywords: 'profile профиль', run: () => (profilesOpen.value = true) },
          ...profiles.list.filter((p) => !p.current).map((p) => ({ id: `profile-${p.id}`, title: t('profiles.switchTo', { name: p.name }), icon: 'account_circle', group: g, keywords: 'profile профиль', run: () => profiles.switchTo(p.id) })),
        ]
      : []),
    { id: 'help', title: tr('app.howToConnect'), icon: 'help_outline', group: g, run: () => (help.value = true) },
    { id: 'diag', title: tr('diag.title'), icon: 'network_check', group: g, run: () => (diag.value = true) },
    { id: 'wiring', title: tr('wiring.open'), icon: 'cable', group: g, run: () => wizard.show() },
    ...(canVibrate.value ? [{ id: 'vibration', title: tr('app.vibration'), icon: 'vibration', group: g, keywords: 'haptic вибро', run: toggleHaptics }] : []),
    { id: 'dark', title: $q.dark.isActive ? tr('app.lightTheme') : tr('app.darkTheme'), icon: $q.dark.isActive ? 'light_mode' : 'dark_mode', group: g, run: toggleDark },
    { id: 'translate', title: tr('translate.title'), icon: 'translate', group: g, keywords: 'translation language перевод язык', run: () => (translating.value = true) },
    { id: 'discussions', title: tr('app.discussions'), icon: 'forum', group: g, run: () => window.open(DISCUSSIONS_URL, '_blank') },
    { id: 'report', title: tr('app.report'), icon: 'bug_report', group: g, run: () => window.open(ISSUES_URL, '_blank') },
  ];
  list.push({ id: 'privacy', title: tr('app.privacy'), icon: 'privacy_tip', group: g, keywords: 'privacy конфиденциальность', run: () => window.open(privacyUrl(locale()), '_blank') });
  if (consent.asks) list.push({ id: 'cookies', title: tr('consent.settings'), icon: 'cookie', group: g, run: () => consent.reopen() });
  if (canFullscreen) list.push({ id: 'fullscreen', title: $q.fullscreen.isActive ? tr('app.exitFullscreen') : tr('app.fullscreen'), icon: 'fullscreen', group: g, run: toggleFullscreen });
  if (install.available) list.push({ id: 'install', title: tr('app.install'), icon: 'install_mobile', group: g, run: () => install.prompt() });
  for (const [code, l] of Object.entries(LANGUAGES)) list.push({ id: 'lang:' + code, title: `${tr('app.language')}: ${l.name}`, icon: 'translate', group: g, keywords: 'language язык', run: () => setLanguage(code) });
  for (const id of theme.accents) list.push({ id: 'accent:' + id, title: `${tr('app.accent')}: ${tr('app.accent_' + id)}`, icon: 'palette', group: g, run: () => theme.setAccent(id) });
  return list;
});
const toggleFullscreen = () => $q.fullscreen.toggle().catch(() => {});

const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
</script>

<style>
.page-narrow {
  max-width: 1200px;
  margin: 0 auto;
}
.bottom-nav .nav-tab {
  flex: 1 1 0;
  min-width: 0;
  padding: 0 2px;
  min-height: 56px;
}
.bottom-nav .nav-tab .q-tab__label {
  /* five tabs on a 360 px phone: "Программы", "Vairavimas" must fit without letter spacing; smaller on 320 px */
  font-size: min(11px, 3.1vw);
  letter-spacing: 0;
  line-height: 1.1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
</style>
