import { describe, it, expect, afterEach } from 'vitest';
import { REQ, pwm, parseBw3Status, parseBw2Status, BuWizz, BuWizzSimTransport, BuWizz2SimTransport } from '../src/lib/buwizz.js';
import { SimTransport } from '../src/lib/simulator.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('BuWizz protocol', () => {
  it('BuWizz 3 motor frame: 0x31, four int32 LE, two int8, brake flags, LUT', () => {
    const b = REQ.bw3Motors([127, -127, 0, 1, -64, 64]);
    expect(b.length).toBe(21);
    expect(Array.from(b.slice(0, 9))).toEqual([0x31, 127, 0, 0, 0, 0x81, 0xff, 0xff, 0xff]);
    expect(b[13]).toBe(1);
    expect([b[17], b[18], b[19], b[20]]).toEqual([0xc0, 64, 0b000100, 0]); // port 3 stopped: brake
    expect(REQ.bw3Motors([0, 0, 0, 0, 0, 0])[19]).toBe(0b111111);
    expect(Array.from(REQ.bw3Watchdog(2))).toEqual([0x35, 2]);
    expect(Array.from(REQ.bw3ResetRamps())).toEqual([0x33, ...Array(12).fill(0)]);
    expect(Array.from(REQ.bw3Modes())).toEqual([0x50, 0x10, 0x10, 0x10, 0x10]);
  });

  it('percent → PWM', () => {
    expect([pwm(100), pwm(-100), pwm(50), pwm(0), pwm(300)]).toEqual([127, -127, 64, 0, 127]);
  });

  it('BuWizz 2 frame, full range, brake flags, swapped channels', () => {
    expect(Array.from(REQ.bw2Motors([127, -127, 10, 0]))).toEqual([0x10, 127, 0x81, 10, 0, 0b1000]);
    expect(Array.from(REQ.bw2Motors([127, -127, 10, 0], true))).toEqual([0x10, 0x81, 127, 0, 10, 0b0100]);
    expect(Array.from(REQ.bw2Level(2))).toEqual([0x11, 2]);
  });

  it('status notifications', () => {
    const b = new Uint8Array(54);
    b[0] = 1;
    b[1] = 2 << 3;
    b[2] = 40;
    new DataView(b.buffer).setInt32(22 + 8 + 4, -360, true);
    const s = parseBw3Status(b);
    expect(s.level).toBe(2);
    expect(s.volts).toBeCloseTo(11);
    expect(s.positions).toEqual([0, -360, 0, 0]);
    expect(parseBw3Status(b.slice(0, 20))).toBe(null);
    expect(parseBw2Status(Uint8Array.of(0, 3 << 3, 100, 0)).volts).toBeCloseTo(4);
  });
});

describe('BuWizz on the simulator', () => {
  afterEach(() => (SimTransport.brick = null));

  it('BuWizz 3: drives, turns by degrees with its rotation sensor, stops', async () => {
    const tr = new BuWizzSimTransport();
    const hub = new BuWizz(tr, { version: 3 });
    await hub.connect();
    expect(await hub.getBatteryPct()).toBe(100);
    await hub.setMotor(0, 60, 180);
    expect((await hub.getOutputState(0)).runState).toBeTruthy();
    for (let i = 0; i < 40 && (await hub.getOutputState(0)).runState; i++) await sleep(50);
    const st = await hub.getOutputState(0);
    expect(st.runState).toBe(0);
    expect(st.rotationCount).toBeGreaterThanOrEqual(170);
    await hub.setMotor(5, -100);
    expect(tr.world.motors[5].power).toBe(-100);
    await hub.stopAllMotors();
    expect(tr.world.motors.every((m) => !m.power)).toBe(true);
    await hub.disconnect();
  });

  it('BuWizz 2: four ports, battery from volts', async () => {
    const tr = new BuWizz2SimTransport();
    const hub = new BuWizz(tr, { version: 2 });
    await hub.connect();
    await hub.setMotor(1, 100);
    expect(tr.world.motors[1].power).toBe(100);
    expect(await hub.getBatteryPct()).toBe(89);
    await expect(hub.setMotor(4, 50)).rejects.toThrow();
    await hub.disconnect();
  });
});
