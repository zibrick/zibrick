// Tones played by the browser, for hubs without a speaker (LEGO BOOST, Technic and
// City hubs: the LEGO apps played sounds on the tablet too).
let ctx = null;
let current = null;

const audio = () => {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx ??= new AC();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
};

/** A soft square-ish beep. Resolves at once, like a brick's tone command: the caller waits
 *  for the length itself (and a suspended AudioContext would never report the end). */
export function playBrowserTone(hz, ms) {
  const a = audio();
  stopBrowserTone();
  hz = Number(hz);
  ms = Number(ms);
  if (!a || !(hz > 0 && Number.isFinite(hz)) || !(ms > 0 && Number.isFinite(ms))) return Promise.resolve(); // Web Audio throws on Infinity
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = 'triangle';
  osc.frequency.value = hz;
  const t0 = a.currentTime;
  const end = t0 + ms / 1000;
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(0.25, t0 + 0.01);
  gain.gain.setValueAtTime(0.25, Math.max(t0 + 0.01, end - 0.02));
  gain.gain.linearRampToValueAtTime(0, end);
  osc.connect(gain).connect(a.destination);
  osc.start(t0);
  osc.stop(end + 0.01);
  current = osc;
  osc.onended = () => {
    if (current === osc) current = null;
  };
  return Promise.resolve();
}

export function stopBrowserTone() {
  try {
    current?.stop();
  } catch {}
  current = null;
}
