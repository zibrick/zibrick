// Short spoken hints (the tiles say what they are): the browser's speech synthesis, offline on
// Android and most computers. A new phrase cuts the one before, so quick taps don't queue up.
import { speechLang } from '@/i18n/index.js';

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

export function speakNow(text) {
  if (!canSpeak() || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(String(text));
  u.lang = speechLang();
  u.rate = 0.95;
  speechSynthesis.speak(u);
}
