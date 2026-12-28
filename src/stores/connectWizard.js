import { defineStore } from 'pinia';
import { ref } from 'vue';

// The connect wizard (components/ConnectWizard.vue, mounted once in MainLayout): pick the kit by its
// picture, then the model, then the way of connecting. show(robot) opens it for that robot slot.
export const useConnectWizard = defineStore('connectWizard', () => {
  const open = ref(false);
  const robot = ref(1);
  function show(slot = 1) {
    robot.value = slot;
    open.value = true;
  }
  return { open, robot, show };
});
