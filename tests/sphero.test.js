import { describe, it, expect, beforeEach } from 'vitest';
import { Sphero, SpheroSimTransport, SpheroV1SimTransport, encodeV2, encodeV1, V2Reader, V1Reader, rawMotor, batteryPctOf } from '../src/lib/sphero.js';
import { SimTransport } from '../src/lib/simulator.js';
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

  it('wheel power and battery', () => {
    expect(rawMotor(100)).toEqual([1, 255]);
    expect(rawMotor(-50)).toEqual([2, 128]);
    expect(rawMotor(0)).toEqual([0, 0]);
    expect(batteryPctOf(4.1)).toBe(100);
    expect(batteryPctOf(3.8)).toBe(50);
  });
});

describe('Sphero on the simulator', () => {
  beforeEach(() => (SimTransport.brick = null));

  for (const [kind, T] of [['mini', SpheroSimTransport], ['bolt', SpheroSimTransport], ['sprk', SpheroV1SimTransport]]) {
    it(`${kind}: drives both wheels, lights up, reads the battery`, async () => {
      const tr = new T();
      const ball = new Sphero(tr, { kind });
      await ball.connect();
      await ball.setMotor(0, 60);
      await ball.setMotor(1, -40);
      expect(tr.world.motors[0].power).toBe(60);
      expect(tr.world.motors[1].power).toBe(-40);
      expect(await ball.getBatteryPct()).toBe(83);
      await ball.stopAllMotors();
      expect(tr.world.motors[0].run).toBe(0);
      await ball.disconnect();
    });
  }

  it('models', () => {
    for (const id of ['spheroMini', 'spheroBolt', 'spheroSprk']) {
      expect(brickHas(BRICKS[id], ['motors', 'turn', 'batteryPct'])).toBe(true);
      expect(brickHas(BRICKS[id], 'tacho|sensors')).toBe(false);
    }
  });
});
