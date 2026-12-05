import { describe, it, expect, beforeEach } from 'vitest';
import { WedoHub, WedoSimTransport, REQ, WEDO_DEVICE, motionCm } from '../src/lib/wedo2.js';
import { SimTransport } from '../src/lib/simulator.js';
import { BRICKS, brickHas } from '../src/lib/bricks/index.js';

const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');

describe('WeDo 2.0 messages (as node-poweredup sends them)', () => {
  it('motor, subscribe, tone, light', () => {
    expect(hex(REQ.motor(1, 50))).toBe('01 01 02 32');
    expect(hex(REQ.motor(2, -100))).toBe('02 01 02 9c');
    expect(hex(REQ.subscribe(2, 35, 0))).toBe('01 02 02 23 00 01 00 00 00 00 01');
    expect(hex(REQ.tone(440, 500))).toBe('05 02 04 b8 01 f4 01');
    expect(hex(REQ.lightMode())).toBe('06 17 01 01');
    expect(hex(REQ.lightColor(9))).toBe('06 04 01 09');
    expect(motionCm([0, 2, 10, 1])).toBe(265);
  });
});

describe('WeDo hub client on the simulated hub', () => {
  beforeEach(() => (SimTransport.brick = null));

  it('drives the motors, plays tones, renames', async () => {
    const tr = new WedoSimTransport();
    const hub = new WedoHub(tr);
    await hub.connect();
    expect(hub.devices.get(1).type).toBe(WEDO_DEVICE.MOTOR);
    await hub.setMotor(0, 60);
    expect(tr.world.motors[0].power).toBe(60);
    await hub.setMotor(1, 0);
    expect(tr.world.motors[1].run).toBe(0);
    await hub.playTone(523, 200);
    expect(tr.lastTone).toEqual([523, 200]);
    expect(await hub.getBatteryPct()).toBe(76);
    await hub.setBrickName('Milo');
    expect(tr.name).toBe('Milo');
    await hub.disconnect();
  });

  it('reads the motion sensor', async () => {
    class SensorSim extends WedoSimTransport {
      static devices = { 1: WEDO_DEVICE.MOTOR, 2: WEDO_DEVICE.MOTION };
    }
    const hub = new WedoHub(new SensorSim());
    await hub.connect();
    expect(await hub.detectSensor(1)).toEqual(['ultrasonic']);
    const b = await hub.readSensor(1, WEDO_DEVICE.MOTION, 0);
    expect(motionCm(b)).toBeGreaterThan(0);
    expect(await hub.readSensor(0, WEDO_DEVICE.MOTION, 0)).toBeNull(); // a motor on A
    await hub.disconnect();
  });

  it('model: motors and sound, no rotation sensors', () => {
    expect(brickHas(BRICKS.wedo2, ['motors', 'tone', 'sensors'])).toBe(true);
    expect(brickHas(BRICKS.wedo2, 'tacho')).toBe(false);
  });
});
