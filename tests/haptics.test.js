// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

describe('haptics', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
  });

  it('vibrates the phone by event, rumbles the gamepad only for strong events, obeys the switch', async () => {
    const vibrate = vi.fn();
    const playEffect = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    Object.defineProperty(navigator, 'getGamepads', { value: () => [{ vibrationActuator: { playEffect } }, null], configurable: true });
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Linux; Android 15)', configurable: true });
    const h = await import('../src/lib/haptics.js');
    h.haptic('tap');
    h.haptic('warn');
    expect(vibrate.mock.calls).toEqual([[10], [[80, 60, 80]]]);
    expect(playEffect).toHaveBeenCalledTimes(1);
    expect(playEffect.mock.calls[0][0]).toBe('dual-rumble');
    h.setHaptics(false);
    h.haptic('stop');
    expect(vibrate).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem('webnxt.haptics')).toBe('false');
    vi.resetModules();
    expect((await import('../src/lib/haptics.js')).hapticsOn()).toBe(false);
  });
});
