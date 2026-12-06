import { describe, it, expect, beforeEach } from 'vitest';
import { Wedo1Hub, Wedo1SimTransport, wedo1Kind, wedo1Power, wedo1Cm, wedo1Tilt } from '../src/lib/wedo1.js';
import { SimTransport } from '../src/lib/simulator.js';
import { BRICKS, brickHas } from '../src/lib/bricks/index.js';

describe('WeDo 1.0 bytes', () => {
  it('power, kinds, sensor values', () => {
    expect(wedo1Power(0)).toBe(0);
    expect(wedo1Power(100)).toBe(127);
    expect(wedo1Power(-100)).toBe(0x81); // −127
    expect(wedo1Power(1)).toBe(28); // above the dead zone
    expect([wedo1Kind(40), wedo1Kind(180), wedo1Kind(238), wedo1Kind(230), wedo1Kind(205)]).toEqual(['tilt', 'motion', 'motor', 'none', 'light']);
    expect(wedo1Cm(68)).toBe(0);
    expect(wedo1Cm(130)).toBe(10);
    expect(wedo1Cm(220)).toBe(255);
    expect([wedo1Tilt(30), wedo1Tilt(80), wedo1Tilt(130), wedo1Tilt(180), wedo1Tilt(230)]).toEqual([1, 2, 0, 3, 4]);
  });
});

describe('WeDo 1.0 hub on the simulator', () => {
  beforeEach(() => (SimTransport.brick = null));

  it('drives both motors', async () => {
    const tr = new Wedo1SimTransport();
    const hub = new Wedo1Hub(tr);
    await hub.connect();
    expect(hub.kinds).toEqual(['motor', 'motor']);
    await hub.setMotor(0, 60);
    await hub.setMotor(1, -60);
    expect(tr.world.motors[0].power).toBe(60);
    expect(tr.world.motors[1].power).toBe(-60);
    await hub.stopAllMotors();
    expect(tr.world.motors[0].run).toBe(0);
    await hub.disconnect();
  });

  it('finds and reads the motion sensor; a sensor port is not driven', async () => {
    class SensorSim extends Wedo1SimTransport {
      static types = [238, 180];
    }
    const hub = new Wedo1Hub(new SensorSim());
    await hub.connect();
    expect(await hub.detectSensor(1)).toEqual(['ultrasonic']);
    const read = BRICKS.wedo1.sensorDrivers.ultrasonic.read;
    expect((await read(hub, 1)).value).toBeGreaterThanOrEqual(0);
    expect(await read(hub, 0)).toBeNull();
    expect(hub.setMotor(1, 50)).toBeUndefined();
    await hub.disconnect();
  });

  it('model: motors, sensors, tones; no rotation sensors, no battery', () => {
    expect(brickHas(BRICKS.wedo1, ['motors', 'turn', 'sensors', 'tone'])).toBe(true);
    expect(brickHas(BRICKS.wedo1, 'tacho|battery')).toBe(false);
  });
});
