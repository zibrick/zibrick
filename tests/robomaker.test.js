import { describe, it, expect } from 'vitest';
import { motorBytes, motorsPacket, motorPower, RoboMaker, RoboMakerSimTransport, EYES } from '../src/lib/robomaker.js';
import { clearField } from '../src/lib/simulator.js';

describe('Clementoni RoboMaker', () => {
  it('motor bytes as seen in the app: forward 01 FF FA, backward 02 FF FA, stop 00 00 FA', () => {
    expect(motorBytes(100)).toEqual([0x01, 0xff, 0xfa]);
    expect(motorBytes(-100)).toEqual([0x02, 0xff, 0xfa]);
    expect(motorBytes(0)).toEqual([0x00, 0x00, 0xfa]);
    expect([...motorsPacket(100, -100)]).toEqual([1, 0xff, 0xfa, 2, 0xff, 0xfa]);
    expect(motorPower(motorBytes(-40))).toBe(-40);
  });

  it('drives the simulated robot, both sides in one write, and stops it', async () => {
    clearField();
    const tr = new RoboMakerSimTransport();
    const rm = new RoboMaker(tr);
    await rm.connect();
    expect(tr.eyes).toBe(EYES.both);
    const before = rm.traffic.length;
    rm.setMotor(0, 60);
    await rm.setMotor(1, -60);
    expect(rm.traffic.length).toBe(before + 1);
    expect(tr.brick.motors.slice(0, 2).map((m) => m.power)).toEqual([60, -60]);
    await rm.disconnect();
    expect(tr.brick.motors[0].power).toBe(0);
    expect(tr.eyes).toBe(EYES.off);
    clearField();
  });
});
