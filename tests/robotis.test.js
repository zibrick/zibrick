import { describe, it, expect, beforeEach } from 'vitest';
import { RobotisCM, RobotisSimTransport, packet, crc16, PacketReader, motorValue, INST } from '../src/lib/robotis.js';
import { SimTransport } from '../src/lib/simulator.js';
import { BRICKS, brickHas } from '../src/lib/bricks/index.js';

const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');

describe('Dynamixel Protocol 2.0', () => {
  it('packets and CRC as in the ROBOTIS e-Manual', () => {
    // the manual's example: ping ID 1 → FF FF FD 00 01 03 00 01 19 4E
    expect(hex(packet(1, INST.PING))).toBe('ff ff fd 00 01 03 00 01 19 4e');
    expect(crc16([0xff, 0xff, 0xfd, 0x00, 0x01, 0x03, 0x00, 0x01])).toBe(0x4e19);
  });

  it('byte stuffing goes both ways', () => {
    const p = packet(200, INST.WRITE, [0x10, 0x00, 0xff, 0xff, 0xfd, 0x01]);
    const got = [];
    new PacketReader((x) => got.push(x)).push([0x00, ...p]);
    expect(got).toEqual([{ id: 200, inst: INST.WRITE, params: [0x10, 0x00, 0xff, 0xff, 0xfd, 0x01] }]);
  });

  it('motor speed values', () => {
    expect(motorValue(100)).toBe(1023);
    expect(motorValue(-100)).toBe(2047);
    expect(motorValue(0)).toBe(0);
  });
});

describe('CM-150 on the simulator', () => {
  beforeEach(() => (SimTransport.brick = null));

  it('connects, drives both motors, reads the ultrasonic sensor', async () => {
    const tr = new RobotisSimTransport();
    const cm = new RobotisCM(tr);
    await cm.connect();
    expect((await cm.getDeviceInfo()).name).toBe('CM-150');
    await cm.setMotor(0, 50);
    await cm.setMotor(1, -50);
    expect(tr.world.motors[0].power).toBe(50);
    expect(tr.world.motors[1].power).toBe(-50);
    await cm.stopAllMotors();
    expect(tr.world.motors[1].run).toBe(0);
    const us = await BRICKS.robotisDream.sensorDrivers.ultrasonic.read(cm, 1);
    expect(us.value).toBeGreaterThan(0);
    await cm.disconnect();
  });

  it('model', () => {
    expect(brickHas(BRICKS.robotisDream, ['motors', 'turn', 'sensors'])).toBe(true);
    expect(brickHas(BRICKS.robotisDream, 'tacho|battery|batteryPct')).toBe(false);
  });
});
