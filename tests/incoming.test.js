import { describe, it, expect } from 'vitest';
import { shareCodeIn } from '../src/lib/incoming.js';

describe('programs shared to the app', () => {
  it('finds a ZiBrick program link inside shared text', () => {
    expect(shareCodeIn('Look: https://zibrick.app/#/blocks?share=AbC-12_x cool')).toBe('AbC-12_x');
    expect(shareCodeIn('https://zibrick.app/#/blocks?m=nxt&share=Q1')).toBe('Q1');
    expect(shareCodeIn('https://evil.example/#/blocks?share=Q1')).toBeNull();
    expect(shareCodeIn('')).toBeNull();
    expect(shareCodeIn(undefined)).toBeNull();
  });
});
