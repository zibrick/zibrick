import { describe, it, expect, afterEach, vi } from 'vitest';
import { outputCommon, outputReport, parseInput, triggerResistance, isDualSenseId, PLAYER_LIGHTS } from '../src/lib/dualsense.js';
import { getPads, setVirtualPad } from '../src/lib/gamepads.js';
import { crc32 } from '../src/lib/zip.js';

describe('DualSense over WebHID', () => {
  afterEach(() => setVirtualPad(null));

  it('knows a DualSense by its gamepad id', () => {
    expect(isDualSenseId('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')).toBe(true);
    expect(isDualSenseId('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')).toBe(true);
    expect(isDualSenseId('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)')).toBe(false); // DualShock 4
  });

  it('builds the output: light, player lights, rumble, triggers; USB and Bluetooth with its CRC', () => {
    const c = outputCommon({ light: [10, 20, 300], player: PLAYER_LIGHTS[1], rumble: [200, 100], r2: triggerResistance(2, 3) });
    expect(c.length).toBe(47);
    expect([c[0], c[1]]).toEqual([0x07, 0x14]);
    expect([...c.slice(44, 47)]).toEqual([10, 20, 255]);
    expect(c[43]).toBe(0b01010);
    expect([c[2], c[3]]).toEqual([100, 200]);
    expect(c[10]).toBe(0x21);
    expect(outputReport(c, false)).toMatchObject({ id: 0x02 });
    const bt = outputReport(c, true, 3);
    expect(bt.id).toBe(0x31);
    expect(bt.data.length).toBe(77);
    expect([bt.data[0], bt.data[1]]).toEqual([0x30, 0x10]);
    const crc = new DataView(bt.data.buffer).getUint32(73, true);
    expect(crc).toBe(crc32(Uint8Array.from([0xa2, 0x31, ...bt.data.slice(0, 73)])));
  });

  it('trigger resistance: zones from the start point, 3 bits of force each', () => {
    const r = triggerResistance(8, 2); // zones 8 and 9, force 1 each
    expect([...r.slice(0, 7)]).toEqual([0x21, 0x00, 0x03, 0x00, 0x00, 0x00, 0x09]);
    expect(triggerResistance()[0]).toBe(0x05);
  });

  it('reads a USB report into the standard gamepad layout', () => {
    const d = new Uint8Array(63);
    d.set([128, 0, 255, 128, 0, 255], 0); // left stick up, right stick right, R2 full
    d[7] = 0x20 | 0x02; // cross, d-pad right
    d[52] = 0x05; // discharging, 55 %
    const p = parseInput(0x01, d, false);
    expect(p.axes.map((v) => Math.round(v))).toEqual([0, -1, 1, 0]);
    expect(p.buttons[0].pressed).toBe(true);
    expect(p.buttons[15].pressed).toBe(true);
    expect(p.buttons[7].value).toBe(1);
    expect(p.battery).toBe(55);
  });

  it('the WebHID pad takes the place of the browser one', () => {
    const native = { id: 'Wireless Controller (Vendor: 054c Product: 0ce6)', index: 0, connected: true };
    const other = { id: 'Xbox', index: 1, connected: true };
    vi.stubGlobal('navigator', { getGamepads: () => [native, other] });
    expect(getPads()).toEqual([native, other]);
    setVirtualPad({ id: 'DualSense', index: 9, connected: true, axes: [], buttons: [] });
    expect(getPads().map((p) => [p.id, p.index])).toEqual([['DualSense', 0], ['Xbox', 1]]);
    vi.unstubAllGlobals();
  });
});
