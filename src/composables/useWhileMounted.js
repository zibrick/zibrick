import { onMounted, onBeforeUnmount } from 'vue';

/**
 * Calls start() when the component mounts and the function it returns on unmount.
 * Used to switch on polling only while a panel is visible:
 *   useWhileMounted(() => sensors.watch())
 */
export function useWhileMounted(start) {
  let stop;
  onMounted(() => (stop = start()));
  onBeforeUnmount(() => stop?.());
}
