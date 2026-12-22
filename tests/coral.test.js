import { describe, it, expect, afterEach } from 'vitest';
import { REQ, parseNotification, Coral, CoralSimTransport, CoralSingleSimTransport, CoralBleTransport, CORAL_SERVICE } from '../src/lib/coral.js';
import { clearField } from '../src/lib/simulator.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('Coral protocol', () => {
  it('commands: one id byte, then little-endian fields', () => {
    expect(Array.from(REQ.info())).toEqual([0]);
    expect(Array.from(REQ.notify(50))).toEqual([40, 50, 0]);
    expect(Array.from(REQ.beep(440))).toEqual([112, 0, 0xb8, 0x01, 0]);
    expect(Array.from(REQ.light(6))).toEqual([110, 6, 0, 100]);
    expect(Array.from(REQ.run(1, -60))).toEqual([140, 1, 60, 122, 1, 1]); // speed, then run counterclockwise
    expect(Array.from(REQ.runDegrees(2, 50, 360))).toEqual([140, 2, 50, 124, 2, 0x68, 0x01, 0, 0, 0]);
    expect(Array.from(REQ.stop(3))).toEqual([138, 3]);
  });

  it('notification: battery, IMU, motors; an unknown record ends the reading', () => {
    const motor = [10, 2, 1, 0, 0, 0, 0, 25, 0xf0, 0xff, 0xff, 0xff, 0xff]; // right motor at −16°
    const imu = [1, 0, 0, 90, 0, 0xfb, 0xff, 3, 0, ...Array(12).fill(0)];
    const recs = [0, 77, 1, ...imu, ...motor, 99, 1, 2];
    const s = parseNotification(Uint8Array.of(60, recs.length, 0, ...recs));
    expect(s.battery).toBe(77);
    expect(s.usb).toBe(true);
    expect(s.imu).toEqual({ yaw: 90, pitch: -5, roll: 3 });
    expect(s.motors[2]).toEqual({ state: 1, speed: 25, position: -16 });
    expect(parseNotification(Uint8Array.of(61))).toBe(null);
  });

  it('chooser: LEGO manufacturer data, Coral group and kind', () => {
    const o = new CoralBleTransport().requestOptions();
    const md = o.filters[0].manufacturerData[0];
    expect(md.companyIdentifier).toBe(0x0397);
    expect(Array.from(md.dataPrefix)).toEqual([2, 1]);
    expect(o.optionalServices).toEqual([CORAL_SERVICE]);
  });
});

describe('Coral on the simulator', () => {
  afterEach(() => clearField());

  it('Double Motor: battery, turn by degrees until its reply, stop', async () => {
    const tr = new CoralSimTransport();
    const hub = new Coral(tr, { kind: 'double' });
    await hub.connect();
    expect(await hub.getBatteryPct()).toBe(100);
    expect(hub.tilt).toEqual({ yaw: 0, pitch: 0, roll: 0 });
    await hub.setMotor(0, 60, 180);
    expect((await hub.getOutputState(0)).runState).toBeTruthy();
    for (let i = 0; i < 60 && (await hub.getOutputState(0)).runState; i++) await sleep(50);
    const st = await hub.getOutputState(0);
    expect(st.runState).toBe(0);
    expect(st.rotationCount).toBeGreaterThanOrEqual(170);
    await hub.setMotor(1, -100);
    expect(tr.world.motors[1].power).toBe(-100);
    await hub.stopAllMotors();
    expect(tr.world.motors[1].power).toBe(0);
    await hub.disconnect();
  });

  it('Single Motor: one port', async () => {
    const hub = new Coral(new CoralSingleSimTransport(), { kind: 'single' });
    await hub.connect();
    await expect(hub.setMotor(1, 50)).rejects.toThrow();
    await hub.setMotor(0, 50);
    await hub.disconnect();
  });
});
