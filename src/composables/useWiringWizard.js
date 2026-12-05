import { ref } from 'vue';

// Opens the "what goes where" wizard from anywhere (menu, Drive, Sensors).
const open = ref(false);
export const useWiringWizard = () => ({ open, show: () => (open.value = true) });
