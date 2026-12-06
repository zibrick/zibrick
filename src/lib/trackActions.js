// A train's color sensor looking down at the track: any color it sees can do something.
// DUPLO trains (lib/duplotrain.js) and City trains with the Color & Distance sensor (88007)
// both report LEGO color numbers 0–10. The user picks an action per color on the Drive tab.
import { TRACK_ACTIONS } from './duplotrain.js';

export const TRACK_COLORS = [9, 6, 5, 7, 3, 4, 10, 8, 1, 2, 0]; // the order shown: the action bricks first
export const COLOR_NAMES = { 0: 'black', 1: 'magenta', 2: 'purple', 3: 'blue', 4: 'azure', 5: 'turquoise', 6: 'green', 7: 'yellow', 8: 'orange', 9: 'red', 10: 'white', 11: 'brown' };
export const COLOR_CSS = { 0: '#222', 1: '#e0409a', 2: '#8a3ec8', 3: '#2c6fe0', 4: '#5ec8f0', 5: '#22c0a8', 6: '#2fae3c', 7: '#f5d020', 8: '#ff8a1f', 9: '#e53030', 10: '#f4f4f4', 11: '#7a4a24' };

// The blocks' color numbers (NXT / EV3 color sensor, and the 88007 or SPIKE sensor through their
// drivers): 1 black … 6 white, 7 brown (EV3) → the LEGO numbers above (11 = brown, ours).
export const NXT_TO_LEGO = { 1: 0, 2: 3, 3: 6, 4: 7, 5: 9, 6: 10, 7: 11 };

/** The colors a source can see: a train's sensor all of LEGO's, a robot's sensor the blocks' six (EV3: + brown). */
export const colorsFor = (kind, ev3 = false) => (kind === 'lego' ? TRACK_COLORS : [9, 6, 7, 3, 10, 0, ...(ev3 ? [11] : [])]);

// what a color can do; the last four are the DUPLO train's own sounds
export const ACTIONS = ['none', 'stop', 'pause', 'reverse', 'slow', 'fast', 'horn', 'lights', 'brake', 'departure', 'refill', 'steam'];
export const DUPLO_SOUND_ACTIONS = { brake: 1, departure: 2, refill: 3, steam: 5 }; // DuploTrain.playSound(n)
export const PAUSE_MS = 3000; // "station": stand, then go on the same way
export const SLOW_K = 0.5; // "slow" zone: half the speed until a "fast" brick or a stop

/** The actions a train has out of the box: the DUPLO bricks as the train itself does them. */
export function defaultTrackActions(duplo) {
  if (duplo) return { ...TRACK_ACTIONS };
  return { 9: 'stop', 7: 'horn', 3: 'slow', 5: 'fast', 6: 'fast', 10: 'lights' };
}

/** Actions offered for a train: the DUPLO sounds only where there's the DUPLO speaker. */
export const actionsFor = (duplo, train = true) =>
  ACTIONS.filter((a) => (duplo || !(a in DUPLO_SOUND_ACTIONS)) && (train || a !== 'lights'));
