import { watch, onBeforeUnmount } from 'vue';

/** Keep the screen awake while active() is true (Screen Wake Lock API). */
export function useWakeLock(active) {
  let lock = null;

  async function acquire() {
    if (!('wakeLock' in navigator) || lock || document.hidden || !active()) return;
    try {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => (lock = null));
    } catch {
      lock = null; // e.g. battery saver; not critical
    }
  }

  function release() {
    lock?.release().catch(() => {});
    lock = null;
  }

  // the lock is dropped when the tab is hidden; take it again on return
  const onVisibility = () => !document.hidden && acquire();
  document.addEventListener('visibilitychange', onVisibility);

  watch(active, (on) => (on ? acquire() : release()), { immediate: true });

  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', onVisibility);
    release();
  });
}
