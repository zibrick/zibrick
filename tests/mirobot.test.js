import { describe, it, expect } from 'vitest';
describe('Mi Robot battery', () => {
  it('reads the voltage from the status packet of a real controller', async () => {
    const { parseBatteryMv } = await import('../src/lib/mirobot.js');
    const hex = (s) => Uint8Array.from(s.split(' ').map((h) => parseInt(h, 16)));
    expect(parseBatteryMv(hex('55 02 06 00 c8 00 00 00 31 ce 00 00 00 00 00 00 00 00 66 aa'))).toBe(12750);
    expect(parseBatteryMv(hex('55 01 02 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 56 aa'))).toBe(null);
    expect(parseBatteryMv(hex('55 02 06 00 c8 00 00 00 31 ce 00 00 00 00 00 00 00 00 00 aa'))).toBe(null); // bad checksum
  });
});
