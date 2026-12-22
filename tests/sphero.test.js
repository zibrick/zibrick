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

  for (const [kind, T] of [['mini', SpheroSimTransport], ['bolt', SpheroSimTransport], ['sprk', SpheroV1SimTransport], ['classic', SpheroClassicSimTransport], ['bb8', SpheroV1SimTransport], ['ollie', SpheroV1SimTransport], ['bb9e', SpheroSimTransport], ['r2d2', SpheroSimTransport]]) {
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
    for (const id of ['spheroMini', 'spheroBolt', 'spheroSprk', 'spheroClassic', 'spheroBb8', 'spheroBb9e', 'spheroR2d2', 'spheroR2q5', 'spheroOllie', 'spheroRvr']) {
      expect(brickHas(BRICKS[id], ['motors', 'turn', 'batteryPct'])).toBe(true);
      expect(brickHas(BRICKS[id], 'tacho|sensors')).toBe(false);
    }
  });

  it('droids: LED mask, three legs for R2-D2, animations', async () => {
    const tr = new SpheroSimTransport();
    const r2 = new Sphero(tr, { kind: 'r2d2' });
    await r2.connect();
    const cmds = tr.commands.map(([d, c, data]) => hex([d, c, ...data]));
    expect(cmds).toContain('17 0d 01'); // three legs
    expect(cmds).toContain('1a 0e 00 88 ff ff'); // logic displays and holo projector on
    expect(cmds).toContain('1a 0e 00 77 00 ff 00 00 ff 00'); // green front and back
    await r2.playAnimation();
    await r2.playAnimation();
    expect(tr.commands.slice(-2).map(([d, c, data]) => hex([d, c, ...data]))).toEqual(['17 05 00 15', '17 05 00 0c']);
    await r2.disconnect();

    const tr2 = new SpheroSimTransport();
    const bb = new Sphero(tr2, { kind: 'bb9e' });
    await bb.connect();
    await bb.setColor(1, 2, 3);
    expect(hex(tr2.commands.at(-1).flat())).toBe('1a 0e 00 07 01 02 03');
    expect(tr2.commands.some(([d, c]) => d === 0x17 && c === 0x0d)).toBe(false); // no legs
    await bb.disconnect();
  });

  it('droids wait between commands on a real link', async () => {
    const sent = [];
    const tr = { send: async (b) => sent.push(performance.now()), onbytes: null };
    const bb = new Sphero(tr, { kind: 'bb9e' });
    bb._cmd([0x1a, 0x0e], [0, 7, 1, 2, 3], { ms: 1 });
    await bb._cmd([0x1a, 0x0e], [0, 7, 1, 2, 3], { ms: 1 });
    expect(sent[1] - sent[0]).toBeGreaterThanOrEqual(110);
  });

  it('RVR: packets with target and source ids, tank driving repeated, turns by its heading', async () => {
    // the example packets in tools/research/sphero-ollie-rvr.md (worked out from the published format)
    expect(hex(encodeV2({ did: 0x13, cid: 0x0d, seq: 0, tid: 0x11, sid: 0x01 }))).toBe('8d 3a 11 01 13 0d 00 93 d8');
    expect(hex(encodeV2({ did: 0x16, cid: 0x33, seq: 3, tid: 0x12, sid: 0x01, data: [0x40, 0xc0] }))).toBe('8d 3a 12 01 16 33 03 40 c0 66 d8');
    const tr = new SpheroSimTransport();
    const rvr = new Sphero(tr, { kind: 'rvr' });
    await rvr.connect();
    await Promise.all([rvr.setMotor(0, 100), rvr.setMotor(1, -50)]);
    await new Promise((r) => setTimeout(r, 10));
    expect(hex(tr.commands.at(-1).flat())).toBe('16 33 7f c1'); // 127, −64
    expect(tr.world.motors[0].power).toBe(100);
    expect(tr.world.motors[1].power).toBe(-50);
    await new Promise((r) => setTimeout(r, 560));
    expect(tr.commands.filter(([d, c]) => d === 0x16 && c === 0x33).length).toBeGreaterThanOrEqual(2); // again before its 2 s timeout
    await rvr.stopAllMotors();
    await new Promise((r) => setTimeout(r, 10));
    expect(tr.world.motors[0].power).toBe(0);
    expect(await rvr.getBatteryPct()).toBe(87);
    await rvr.setColor(1, 2, 3);
    expect(hex(tr.commands.at(-1).flat().slice(0, 9))).toBe('1a 1a 00 03 ff ff 01 02 03');
    const before = (tr.world.robot.heading * 180) / Math.PI;
    await rvr.turnBy(-90);
    expect((tr.world.robot.heading * 180) / Math.PI - before).toBeCloseTo(-90, -1);
    await rvr.disconnect();
  });
});
