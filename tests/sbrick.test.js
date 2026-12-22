import { describe, it, expect, afterEach } from 'vitest';
import { SBRICK, CUBES, MotorBox, MotorBoxSimTransport, CircuitCubesSimTransport } from '../src/lib/sbrick.js';
import { clearField } from '../src/lib/simulator.js';
import { BRICKS, brickHas } from '../src/lib/bricks/index.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('SBrick and Circuit Cubes protocols', () => {
  it('SBrick: drive, brake, ports A B C D = channels 0 2 1 3, battery', () => {
    expect(Array.from(SBRICK.motor(0, 100))).toEqual([0x01, 0, 0, 255]);
    expect(Array.from(SBRICK.motor(1, -50))).toEqual([0x01, 2, 1, 128]);
    expect(Array.from(SBRICK.motor(2, 0))).toEqual([0x00, 1]);
    expect(SBRICK.volts(Uint8Array.of(0x08, 0x5f))).toBeCloseTo(((0x5f08 >> 4) * 0.83875) / 127); // ~10 V
  });

  it('Circuit Cubes: all three channels in one string, dead zone, battery', () => {
    expect(CUBES.motors([100, -50, 0])).toBe('+255a-155b+000c');
    expect(CUBES.motors([1, 0, 0])).toBe('+057a+000b+000c');
    expect(CUBES.motors([0, 0, 0])).toBe('0');
    expect(CUBES.batteryPct('3.73')).toBe(48);
    expect(CUBES.batteryPct('')).toBe(null);
  });

  it('models', () => {
    expect(brickHas(BRICKS.sbrick, ['motors', 'turn', 'battery'])).toBe(true);
    expect(brickHas(BRICKS.circuitCubes, ['motors', 'turn', 'batteryPct'])).toBe(true);
    expect(brickHas(BRICKS.sbrick, 'tacho|sensors')).toBe(false);
  });
});

describe('SBrick and Circuit Cubes on the simulator', () => {
  afterEach(() => clearField());

  it('SBrick: drives, repeats driving for its watchdog, battery, stop brakes all', async () => {
    const tr = new MotorBoxSimTransport();
    const hub = new MotorBox(tr, { kind: 'sbrick' });
    await hub.connect();
    await hub.setMotor(0, 60);
    await hub.setMotor(3, -100);
    expect(tr.world.motors[0].power).toBe(60);
    expect(tr.world.motors[3].power).toBe(-100);
    const before = tr.sent.length;
    await sleep(300);
    expect(tr.sent.length).toBeGreaterThan(before); // driving again before the 0.5 s watchdog
    expect(await hub.getBatteryMv()).toBeGreaterThan(8500);
    await hub.stopAllMotors();
    expect(tr.world.motors.map((m) => m.power)).toEqual([0, 0, 0, 0]);
    const after = tr.sent.length;
    await sleep(300);
    expect(tr.sent.length).toBe(after); // nothing turns: nothing to repeat
    await hub.disconnect();
  });

  it('Circuit Cubes: motors, battery reply, stop', async () => {
    const tr = new CircuitCubesSimTransport();
    const cube = new MotorBox(tr, { kind: 'cubes' });
    await cube.connect();
    await cube.setMotor(1, -100);
    expect(tr.world.motors[1].power).toBe(-100);
    expect(await cube.getBatteryPct()).toBe(73);
    await cube.stopAllMotors();
    expect(tr.world.motors[1].power).toBe(0);
    await cube.disconnect();
  });
});
