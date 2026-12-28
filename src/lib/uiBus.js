import { ref } from 'vue';

// Requests from one part of the app to another that has the dialog: "open the drive settings"
// (What's new → Show). The listener opens it and sets it back to false (also when it mounts later).
export const driveSettingsRequest = ref(false);
