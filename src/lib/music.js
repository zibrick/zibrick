import { t } from '../i18n/index.js';
// Tiny note helpers shared by the sound panel and block programs.

const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 };

/** "C4", "F#5", "Bb3" → Hz. Returns 0 for "R" (rest). */
export function noteToHz(note) {
  const m = /^([A-HR])([#b]?)(\d)?$/i.exec(note.trim());
  if (!m) throw new Error(t('music.badNote', { note }));
  const letter = m[1].toUpperCase();
  if (letter === 'R') return 0;
  let semi = NAMES[letter] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  const octave = m[3] ? Number(m[3]) : 4;
  const midi = 12 * (octave + 1) + semi;
  return Math.round(440 * Math.pow(2, (midi - 69) / 12));
}

/** "C4:200 D4:200 R:100 E4:400" → [[hz, ms], ...] */
export function parseMelody(text) {
  return text
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((tok) => {
      const [n, d] = tok.split(':');
      return [noteToHz(n), Number(d) || 250];
    });
}

export const MELODIES = {
  hooray: 'C5:120 E5:120 G5:120 R:60 E5:120 G5:360',
  christmasTree: 'C4:250 A4:250 A4:250 G4:250 A4:250 F4:250 C4:250 C4:250 C4:250 A4:250 A4:250 Bb4:250 G4:250 C5:750',
  scale: 'C4:200 D4:200 E4:200 F4:200 G4:200 A4:200 B4:200 C5:400',
  siren: 'A4:300 D5:300 A4:300 D5:300 A4:300 D5:300',
  startup: 'C5:80 E5:80 G5:80 C6:200',
};

export const PIANO_KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
