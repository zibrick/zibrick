import { describe, it, expect } from 'vitest';
import { parseCommand } from '../src/lib/voice.js';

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
});
