import { describe, it, expect } from 'vitest';
import { padMap, assignButton, buttonName, readPadState, DEFAULT_PAD_MAP } from '../src/lib/gamepadMap.js';

const pad = (pressed = {}, axes = [0, 0, 0, 0]) => ({
  axes,
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i in pressed, value: pressed[i] ?? 0 })),
});

describe('gamepad mapping', () => {
  it('defaults: standard mapping, saved actions over them', () => {
    expect(padMap(null)).toEqual(DEFAULT_PAD_MAP);
    expect(padMap({ horn: 5 }).horn).toBe(5);
    expect(padMap({ horn: null }).horn).toBe(null);
  });

  it('one button, one action', () => {
    const m = assignButton(padMap(null), 'horn', 3); // △ was Stop: Stop gets □, the horn's button
    expect(m.horn).toBe(3);
    expect(m.stop).toBe(2);
    expect(assignButton({ ...padMap(null), horn: null }, 'horn', 3).stop).toBe(null); // nothing to swap
  });

  it('button names: PlayStation shapes, Xbox letters', () => {
    expect(buttonName(0, 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)')).toBe('✕');
    expect(buttonName(7, 'Xbox 360 Controller')).toBe('RT');
    expect(buttonName(0, 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)')).toBe('A');
    expect(buttonName(null, '')).toBe('—');
    expect(buttonName(20, '')).toBe('#21');
    expect(buttonName(0, 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)')).toBe('B'); // Nintendo: B at the bottom
    expect(buttonName(1, 'Pro Controller (Vendor: 057e)')).toBe('A');
    expect(buttonName(0, 'USB Gamepad (Vendor: 0079 Product: 0006)', false)).toBe('#1'); // layout unknown: numbers
  });

  it('reading: stick, triggers, d-pad and buttons through the mapping', () => {
    const m = padMap(null);
    expect(readPadState(pad({}, [0.5, -1, 0, 0]), m)).toEqual({ x: 0.5, y: 1, pressed: [] });
    expect(readPadState(pad({}, [0, 0, 0.5, -1]), m, 'right')).toMatchObject({ x: 0.5, y: 1 });
    expect(readPadState(pad({ 7: 0.8, 6: 0.3 }), m).y).toBeCloseTo(0.5);
    expect(readPadState(pad({ 0: 1, 3: 1 }), m).pressed).toEqual(['action', 'stop']);
    const swapped = assignButton(m, 'action', 5); // R1 = Action
    expect(readPadState(pad({ 5: 1 }), swapped).pressed).toEqual(['action']);
    expect(readPadState(pad({ 0: 1 }), swapped).pressed).toEqual([]); // R1 had nothing: ✕ is free now
    expect(readPadState(pad({ 4: 1 }), assignButton(m, 'gas', 4)).y).toBe(1); // a digital button as gas
  });
});

describe('triggers as in a car', () => {
  it('gas drives, the other trigger brakes first, reverses after a pause', async () => {
    const { triggerDrive } = await import('../src/lib/gamepadMap.js');
    const mem = {};
    expect(triggerDrive(0.5, 0, mem, 0)).toBe(0.5); // half pressed: half speed
    expect(triggerDrive(0, 0, mem, 100)).toBeNull();
    expect(triggerDrive(0, 1, mem, 200)).toBe(0); // just driving forward: the brake
    expect(triggerDrive(0, 1, mem, 900)).toBe(0); // held: still the brake
    expect(triggerDrive(0, 0, mem, 1000)).toBeNull();
    expect(triggerDrive(0, 0, mem, 1500)).toBeNull(); // a pause: the way is forgotten
    expect(triggerDrive(0, 0.8, mem, 1600)).toBe(-0.8); // from rest: reverse
    expect(triggerDrive(1, 0.8, mem, 1700)).toBe(0); // gas while reversing: the brake
  });
});
