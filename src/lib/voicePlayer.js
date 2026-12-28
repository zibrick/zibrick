// Playing a recorded sound in another voice (lib/voiceFx.js) with Web Audio, and getting its
// samples for a brick sound file. Browser only.

import { applyVoice, normVoice } from './voiceFx.js';

let ctx = null;
const audio = () => (ctx ??= new (globalThis.AudioContext || globalThis.webkitAudioContext)());

const decoded = new Map(); // data: URL → { samples, rate }; a program plays the same clip many times
async function decode(url) {
  if (decoded.has(url)) return decoded.get(url);
  const bytes = await (await fetch(url)).arrayBuffer();
  const buf = await audio().decodeAudioData(bytes);
  const samples = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < ch.length; i++) samples[i] += ch[i] / buf.numberOfChannels;
  }
  const out = { samples, rate: buf.sampleRate };
  if (decoded.size > 8) decoded.delete(decoded.keys().next().value);
  decoded.set(url, out);
  return out;
}

/** The clip's samples said in `voice`: { samples, rate }. */
export async function voiceSamples(url, voice) {
  const { samples, rate } = await decode(url);
  return { samples: applyVoice(samples, rate, voice), rate };
}

/**
 * Play a clip in a voice. Returns { done, stop() }; `done` resolves when it ends or is stopped.
 * The plain voice plays the recording as it is, through an <audio> element.
 */
export function playVoice(url, voice) {
  let stopFn = () => {};
  const done = new Promise((resolve) => {
    const finish = () => resolve();
    if (!normVoice(voice)) {
      const a = new Audio(url);
      a.onended = a.onerror = finish;
      a.play().catch(finish);
      stopFn = () => {
        a.pause();
        finish();
      };
      return;
    }
    let src = null;
    let stopped = false;
    stopFn = () => {
      stopped = true;
      try {
        src?.stop();
      } catch {}
      finish();
    };
    voiceSamples(url, voice)
      .then(({ samples, rate }) => {
        if (stopped) return;
        const ac = audio();
        ac.resume?.();
        const buf = ac.createBuffer(1, samples.length, rate);
        buf.copyToChannel(samples, 0);
        src = ac.createBufferSource();
        src.buffer = buf;
        src.connect(ac.destination);
        src.onended = finish;
        src.start();
      })
      .catch(finish);
  });
  return { done, stop: () => stopFn() };
}
