import { describe, it, expect } from 'vitest';
import { parseCommand, voiceMove, carVoice, carInput } from '../src/lib/voice.js';

describe('voice commands', () => {
  it('finds the command word in a phrase', () => {
    expect(parseCommand('Робот, вперёд!')).toBe('forward');
    expect(parseCommand('вперед')).toBe('forward');
    expect(parseCommand('поверни налево')).toBe('left');
    expect(parseCommand('Стоп')).toBe('stop');
    expect(parseCommand('go left')).toBe('left');
    expect(parseCommand('бибика')).toBe('horn');
    expect(parseCommand('привет')).toBe(null);
  });
  it('understands Lithuanian', () => {
    expect(parseCommand('Robote, važiuok pirmyn!')).toBe('forward');
    expect(parseCommand('Sukis į kairę')).toBe('left');
    expect(parseCommand('Dešinėn')).toBe('right');
    expect(parseCommand('Sustok')).toBe('stop');
    expect(parseCommand('greičiau')).toBe('faster');
  });
  it('the last command wins', () => {
    expect(parseCommand('вперёд вперёд стоп')).toBe('stop');
  });
  it('a car keeps its way: forward/back straighten, left/right turn and keep going', () => {
    expect(carVoice(null, 'left')).toEqual({ dir: 1, steer: -1 }); // from standing: forward
    expect(carVoice({ dir: -1, steer: 0 }, 'right')).toEqual({ dir: -1, steer: 1 }); // reversing stays reversing
    expect(carVoice({ dir: 1, steer: -1 }, 'forward')).toEqual({ dir: 1, steer: 0 });
    expect(carVoice({ dir: 1, steer: 0 }, 'horn')).toBe(null);
    expect(carInput({ dir: -1, steer: 1 }, 2)).toEqual({ x: 1, y: -1 });
  });
  it('a train keeps going on forward / back and has no turns', () => {
    expect(voiceMove('forward', 1, { train: true }).ms).toBe(Infinity);
    expect(voiceMove('back', 0, { train: true }).y).toBeLessThan(0);
    expect(voiceMove('left', 1, { train: true })).toBe(null);
  });
});
