import { ref } from 'vue';

// navigator.onLine as a ref. Offline only means "no internet": the NXT link
// (Bluetooth / USB) and the whole app keep working.
const online = ref(typeof navigator === 'undefined' ? true : navigator.onLine);
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => (online.value = true));
  window.addEventListener('offline', () => (online.value = false));
}

export const useOnline = () => online;
