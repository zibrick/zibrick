import { describe, it, expect, beforeEach } from 'vitest';
import { Sphero, SpheroSerialTransport, SpheroSimTransport, SpheroV1SimTransport, SpheroClassicSimTransport, encodeV2, encodeV1, V2Reader, V1Reader, rollCommand, batteryPctOf } from '../src/lib/sphero.js';
import { clearField } from '../src/lib/simulator.js';
import { BRICKS, brickHas } from '../src/lib/bricks/index.js';

const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');

describe('Sphero packets', () => {
  it('API v2: framing, checksum, escaping, reading back', () => {
    // Wake, sequence 0, flags "wants a reply" + "activity" (as spherov2.py)
    expect(hex(encodeV2({ did: 0x13, cid: 0x0d, seq: 0 }))).toBe('8d 0a 13 0d 00 d5 d8');
    const esc = encodeV2({ did: 0x16, cid: 0x01, seq: 0x8d, data: [0xab, 0xd8], tid: 0x12 });
    expect(hex(esc.slice(1, -1))).not.toMatch(/\b(8d|d8)\b/);
    const got = [];
    const r = new V2Reader((p) => got.push(p));
    r.push(esc.slice(0, 4));
    r.push(esc.slice(4));
    expect(got).toEqual([{ did: 0x16, cid: 0x01, seq: 0x8d, reply: false, err: 0, data: [0xab, 0xd8] }]);
  });

  it('API v1: command and reply', () => {
    expect(hex(encodeV1({ did: 0x02, cid: 0x20, seq: 1, data: [255, 0, 0, 0] }))).toBe('ff ff 02 20 01 05 ff 00 00 00 d8');
    const got = [];
    new V1Reader((p) => got.push(p)).push([0x00, 0xff, 0xff, 0x00, 0x07, 0x03, 0x01, 0x90, 0x64]);
    expect(got).toEqual([{ err: 0, seq: 7, data: [0x01, 0x90] }]);
  });

  it('drive commands (stabilization stays on) and battery', () => {
    expect(rollCommand('bolt', 100, 0)).toEqual([[0x16, 0x07], [255, 0, 0, 0]]);
    expect(rollCommand('mini', -50, 90)).toEqual([[0x16, 0x07], [128, 1, 14, 1]]); // 270°, backward flag
    expect(rollCommand('sprk', -50, 90)).toEqual([[0x02, 0x30], [128, 1, 14, 1, 1]]);
    expect(rollCommand('classic', -50, 90)).toEqual([[0x02, 0x30], [128, 1, 14, 1]]); // no reverse flag in API 1.20
    expect(rollCommand('classic', 0, 45, true)).toEqual([[0x02, 0x30], [0, 0, 45, 0]]); // brake
    expect(rollCommand('mini', 0, -90)).toEqual([[0x16, 0x07], [0, 1, 14, 0]]);
    expect(batteryPctOf(4.1)).toBe(100);
    expect(batteryPctOf(3.8)).toBe(50);
    expect(batteryPctOf(7.6, 2)).toBe(50);
  });
});

describe('Sphero on the simulator', () => {
  beforeEach(() => clearField());

  for (const [kind, T] of [['mini', SpheroSimTransport], ['bolt', SpheroSimTransport], ['sprk', SpheroV1SimTransport], ['classic', SpheroClassicSimTransport]]) {
    it(`${kind}: rolls straight, turns by heading, lights up, reads the battery`, async () => {
      const tr = new T();
      const ball = new Sphero(tr, { kind });
      await ball.connect();
      await Promise.all([ball.setMotor(0, 60), ball.setMotor(1, 60)]);
      await new Promise((r) => setTimeout(r, 10));
      expect(tr.target).toEqual({ speed: 60, heading: 0 });
      expect(tr.world.motors[0].power).toBe(60);
      expect(tr.world.motors[1].power).toBe(60);
      expect(await ball.getBatteryPct()).toBe(kind === 'classic' ? 75 : 83);
      await ball.stopAllMotors();
      await new Promise((r) => setTimeout(r, 10));
      expect(tr.target?.speed ?? 0).toBe(0); // v1 brakes (null), v2 holds the heading at speed 0
      expect(tr.world.motors[0].run).toBe(0);
      await ball.turnBy(90); // on the spot, then holds the new heading
      expect(tr.target).toEqual({ speed: 0, heading: 90 });
      expect(((tr.world.robot.heading * 180) / Math.PI) % 360).toBeCloseTo(90, -1);
      await ball.disconnect();
    });
  }

  it('Sphero 2.0: raw v1 bytes over the serial port, color and replies', async () => {
    const tr = new SpheroSerialTransport();
    const sent = [];
    tr.writer = { write: async (b) => sent.push(hex(b)) };
    const ball = new Sphero(tr, { kind: 'classic' });
    const pct = ball.getBatteryPct();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r));
    expect(sent[0]).toBe('ff ff 00 20 01 01 dd'); // power state, no BLE wake or anti-DoS first
    // reply in two chunks: FF FF MRSP SEQ DLEN [rec, state, volts hi lo, …] CHK
    const body = [0x00, 0x01, 0x09, 1, 2, 0x03, 0x00, 0, 0, 0, 0]; // 7.68 V, two cells
    const chk = ~body.reduce((a, b) => a + b, 0) & 0xff;
    tr._feed(Uint8Array.from([0xff, 0xff, ...body.slice(0, 4)]));
    tr._feed(Uint8Array.from([...body.slice(4), chk]));
    expect(await pct).toBe(57);
    await ball.setColor(0, 0, 255);
    expect(sent[1]).toBe(hex(encodeV1({ did: 0x02, cid: 0x20, seq: 2, data: [0, 0, 255, 0] })));
    await Promise.all([ball.setMotor(0, 100), ball.setMotor(1, 100)]);
    expect(sent[3]).toBe(hex(encodeV1({ did: 0x02, cid: 0x30, seq: 4, data: [255, 0, 0, 1] }))); // Roll, not raw motors
    await ball.stopAllMotors();
    expect(sent.at(-1).slice(0, 11) + sent.at(-1).slice(14, 17)).toBe('ff ff 02 30 05'); // brake: speed 0, go 0
    expect(sent.at(-1).slice(18, 29)).toBe('00 00 00 00');
    expect(ball._tick).toBe(null);
  });

  it('turning while rolling moves the heading', async () => {
    const tr = new SpheroSimTransport();
    const ball = new Sphero(tr, { kind: 'mini' });
    await ball.connect();
    await Promise.all([ball.setMotor(0, 100), ball.setMotor(1, 0)]); // half forward, half turn right: 90° a second
    await new Promise((r) => setTimeout(r, 520));
    expect(ball.heading).toBeGreaterThan(30);
    expect(ball.heading).toBeLessThan(60);
    expect(tr.target.speed).toBe(50);
    await ball.disconnect();
  });

  it('models', () => {
    for (const id of ['spheroMini', 'spheroBolt', 'spheroSprk', 'spheroClassic']) {
      expect(brickHas(BRICKS[id], ['motors', 'turn', 'batteryPct'])).toBe(true);
      expect(brickHas(BRICKS[id], 'tacho|sensors')).toBe(false);
    }
  });
});
