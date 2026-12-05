import { reactive } from 'vue';

// "Add to home screen": Chrome fires beforeinstallprompt once per page load,
// so catch it at module load and keep it until the user asks.
let deferred = null;
const state = reactive({
  available: false,
  async prompt() {
    if (!deferred) return;
    deferred.prompt();
    await deferred.userChoice.catch(() => {});
    deferred = null;
    state.available = false;
  },
});

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e;
  state.available = true;
});
window.addEventListener('appinstalled', () => {
  deferred = null;
  state.available = false;
});

export function useInstallPrompt() {
  return state;
}
