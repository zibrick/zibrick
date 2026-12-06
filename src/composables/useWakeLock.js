import { watch, onBeforeUnmount } from 'vue';

/** Keep the screen awake while active() is true (Screen Wake Lock API). */
export function useWakeLock(active) {
  let lock = null;
  let gone = false;

  async function acquire() {
    if (!('wakeLock' in navigator) || lock || document.hidden || !active()) return;
    try {
      const l = await navigator.wakeLock.request('screen');
      // switched off (or unmounted) while asking: let it go at once
      if (gone || !active() || lock) return void l.release().catch(() => {});
      lock = l;
      // an old lock's late "release" must not forget the new one
      l.addEventListener('release', () => lock === l && (lock = null));
    } catch {
      // e.g. battery saver; not critical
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
    gone = true;
    document.removeEventListener('visibilitychange', onVisibility);
    release();
  });
}
