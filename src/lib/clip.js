// Sounds the child records with the phone's microphone ("my sound" tile). A clip is kept in the
// program itself as an audio data: URL, so it travels with the file and the share link.

/** A recorded sound as saved in a program: an audio data: URL, at most ~300 KB. */
export const isClip = (s) => typeof s === 'string' && s.length < 400000 && /^data:audio\/[\w.+-]+(;[\w=.+-]+)*;base64,[A-Za-z0-9+/]*={0,2}$/.test(s);

export const CLIP_MAX_SECS = 5;

/**
 * Start recording from the microphone. Returns { stop(), done } where `done` resolves to the
 * data: URL (or null if nothing was recorded); it stops by itself after CLIP_MAX_SECS.
 */
export async function recordClip() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const rec = new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((resolve) => {
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      if (!chunks.length) return resolve(null);
      const r = new FileReader();
      r.onload = () => resolve(isClip(r.result) ? r.result : null);
      r.onerror = () => resolve(null);
      r.readAsDataURL(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
    };
  });
  rec.start();
  const timer = setTimeout(() => rec.state === 'recording' && rec.stop(), CLIP_MAX_SECS * 1000);
  return {
    stop() {
      clearTimeout(timer);
      if (rec.state === 'recording') rec.stop();
    },
    done,
  };
}

export const canRecord = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
