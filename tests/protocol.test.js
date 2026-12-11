import { describe, it, expect, vi } from 'vitest';
import { SerialTransport } from '../src/lib/transport.js';
import { Nxt, MOTOR, SENSOR_TYPE, SENSOR_MODE, LcpError } from '../src/lib/nxt.js';
import { SimTransport, SimBrick, FIELD_ROBOTS } from '../src/lib/simulator.js';
import { joystickToMotors } from '../src/lib/drive.js';
import { ROBOTS } from '../src/lib/robots.js';
import { SENSORS } from '../src/lib/sensors.js';
import { noteToHz, parseMelody } from '../src/lib/music.js';

async function connectSim() {
  FIELD_ROBOTS.set(1, new SimBrick());
  const nxt = new Nxt(new SimTransport());
  await nxt.connect();
  return nxt;
}

describe('Bluetooth framing', () => {
  it('reassembles telegrams split across chunks and glued together', () => {
    const t = new SerialTransport();
    const got = [];
    t.onmessage = (m) => got.push([...m]);
    t._feed(Uint8Array.from([3, 0, 0x02, 0x0b]));
    t._feed(Uint8Array.from([0x00, 2, 0, 0x02, 0x01, 1]));
    t._feed(Uint8Array.from([0]));
    expect(got).toEqual([[0x02, 0x0b, 0x00], [0x02, 0x01]]);
  });

  it('prefixes outgoing telegrams with little-endian length', async () => {
    const t = new SerialTransport();
    const written = [];
    t.writer = { write: async (d) => written.push([...d]) };
    await t.send(Uint8Array.from([0x80, 0x03, 1, 2, 3, 4]));
    expect(written[0]).toEqual([6, 0, 0x80, 0x03, 1, 2, 3, 4]);
  });
});

describe('LCP messages', () => {
  it('builds SET_OUTPUT_STATE per the LEGO spec', async () => {
    const sent = [];
    const nxt = new Nxt({ send: async (d) => sent.push([...d]) });
    await nxt.setMotor(MOTOR.B, -50, 360);
    expect(sent[0]).toEqual([0x80, 0x04, 1, 0xce, 0x03, 0x01, 0x00, 0x20, 0x68, 0x01, 0, 0]);
    await nxt.setMotor(MOTOR.A, 0);
    expect(sent[1]).toEqual([0x80, 0x04, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('builds PLAY_TONE', async () => {
    const sent = [];
    const nxt = new Nxt({ send: async (d) => sent.push([...d]) });
    await nxt.playTone(440, 300);
    expect(sent[0]).toEqual([0x80, 0x03, 0xb8, 0x01, 0x2c, 0x01]);
  });
});

describe('Nxt against the simulator', () => {
  it('reads info, battery, firmware', async () => {
    const nxt = await connectSim();
    expect((await nxt.getDeviceInfo()).name).toBe('SimNXT');
    expect(await nxt.getBatteryMv()).toBeGreaterThan(6000);
    expect((await nxt.getFirmwareVersion()).firmware).toBe('1.28');
    await nxt.setBrickName('Robo');
    expect((await nxt.getDeviceInfo()).name).toBe('Robo');
  });

  it('runs motors and reports tacho', async () => {
    const nxt = await connectSim();
    await nxt.setMotor(MOTOR.A, 100);
    await new Promise((r) => setTimeout(r, 200));
    const s = await nxt.getOutputState(MOTOR.A);
    expect(s.runState).toBe(0x20);
    expect(s.rotationCount).toBeGreaterThan(50);
    await nxt.resetMotorPosition(MOTOR.A);
    expect((await nxt.getOutputState(MOTOR.A)).rotationCount).toBe(0);
  });

  it('stops at the tacho limit', async () => {
    const nxt = await connectSim();
    await nxt.setMotor(MOTOR.C, 100, 90);
    await new Promise((r) => setTimeout(r, 300));
    const s = await nxt.getOutputState(MOTOR.C);
    expect(s.runState).toBe(0);
    expect(s.rotationCount).toBe(90);
  });

  it('lists, uploads, downloads and deletes files', async () => {
    const nxt = await connectSim();
    expect((await nxt.listFiles('*.rso')).map((f) => f.name).sort()).toEqual(['! Click.rso', 'Hello.rso']);
    const data = Uint8Array.from({ length: 200 }, (_, i) => i);
    const progress = vi.fn();
    await nxt.uploadFile('test.txt', data, progress);
    expect(progress).toHaveBeenCalledTimes(4);
    expect([...(await nxt.downloadFile('test.txt'))]).toEqual([...data]);
    await nxt.deleteFile('test.txt');
    await expect(nxt.deleteFile('test.txt')).rejects.toBeInstanceOf(LcpError);
  });

  it('starts and stops programs', async () => {
    const nxt = await connectSim();
    expect(await nxt.getCurrentProgramName()).toBeNull();
    await nxt.startProgram('Demo.rxe');
    await new Promise((r) => setTimeout(r, 20));
    expect(await nxt.getCurrentProgramName()).toBe('Demo.rxe');
  });

  it('exchanges mailbox messages', async () => {
    const nxt = await connectSim();
    expect(await nxt.messageRead(10)).toBeNull();
    await nxt.messageWrite(0, 'hello');
    expect((await nxt.messageRead(10)).text).toBe('hello');
  });

  it('reads sensors through the registry, incl. I2C ultrasonic', async () => {
    const nxt = await connectSim();
    await SENSORS.touch.configure(nxt, 0);
    expect((await SENSORS.touch.read(nxt, 0)).value).toBe(0);
    await SENSORS.lightActive.configure(nxt, 2);
    expect((await SENSORS.lightActive.read(nxt, 2)).value).toBe(62);
    await nxt.setInputMode(3, SENSOR_TYPE.LOWSPEED_9V, SENSOR_MODE.RAW);
    const cm = await nxt.readUltrasonic(3);
    expect(cm).toBeGreaterThan(200); // facing the far wall (field is 300 cm, robot at x=60)
    expect(cm).toBeLessThan(255);
  });

  it('serves concurrent requests in order', async () => {
    const nxt = await connectSim();
    const res = await Promise.all([0, 1, 2].map((p) => nxt.getOutputState(p)));
    expect(res.map((r) => r.port)).toEqual([0, 1, 2]);
  });
});

describe('drive mapping (arcade mixing)', () => {
  const tri = ROBOTS.tribot;
  it('stops inside the dead zone', () => {
    expect(joystickToMotors(0.05, 0.05, tri)).toEqual({ left: 0, right: 0 });
  });
  it('full forward = 100/100', () => {
    expect(joystickToMotors(0, 1, tri)).toEqual({ left: 100, right: 100 });
  });
  it('spins on the spot when only turning', () => {
    const { left, right } = joystickToMotors(1, 0, tri);
    expect(left).toBe(100);
    expect(right).toBe(-100);
  });
  it('never exceeds full power and starts slow outside the dead zone', () => {
    const d = joystickToMotors(1, 1, tri);
    expect(d).toEqual({ left: 100, right: 0 }); // full forward-right: outer wheel full, inner stopped
    const slow = joystickToMotors(0, 0.2, tri);
    expect(slow.left).toBeGreaterThan(0);
    expect(slow.left).toBeLessThan(10);
  });
  it('swaps sides when reversing on Shooterbot', () => {
    const a = joystickToMotors(0.5, -1, ROBOTS.tribot);
    const b = joystickToMotors(0.5, -1, ROBOTS.shooterbot);
    expect(b).toEqual({ left: a.right, right: a.left });
  });
});

describe('music', () => {
  it('converts notes', () => {
    expect(noteToHz('A4')).toBe(440);
    expect(noteToHz('C5')).toBe(523);
    expect(parseMelody('C4:200 R:100')).toEqual([[262, 200], [0, 100]]);
  });
});

describe('I2C detection', () => {
  it('finds the ultrasonic sensor only where it is plugged in', async () => {
    const { Nxt } = await import('../src/lib/nxt.js');
    const { SimTransport } = await import('../src/lib/simulator.js');
    const nxt = new Nxt(new SimTransport());
    await nxt.connect();
    const found = [];
    for (let p = 0; p < 4; p++) found.push(await nxt.detectI2c(p));
    expect(found).toEqual([false, false, false, true]);
    await nxt.disconnect();
  });
});

describe('simulator geometry', () => {
  it('turning the wheels by angle × axle / wheel degrees turns the robot by that angle', () => {
    const b = new SimBrick();
    b.robot.x = 150;
    b.robot.y = 100; // away from the walls
    b.drive = { left: 1, right: 2, dirLeft: 1, dirRight: 1, wheel: 3.6, axle: 8.8 };
    const deg = Math.round((90 * 8.8) / 3.6);
    Object.assign(b.motors[1], { run: 1, power: 40, limit: deg });
    Object.assign(b.motors[2], { run: 1, power: -40, limit: deg });
    for (let i = 0; i < 200 && (b.motors[1].run || b.motors[2].run); i++) {
      b._last = performance.now() - 20;
      b.step();
    }
    expect(b.motors[1].run).toBe(0);
    expect((b.robot.heading * 180) / Math.PI).toBeCloseTo((deg * 3.6) / 8.8, 1); // ≈ 90°
  });
});

describe('serial port chooser options', () => {
  it('Android: filtered to Bluetooth serial (or Chrome never asks for "Nearby devices"); elsewhere every port', async () => {
    const { serialRequestOptions, SPP_UUID } = await import('../src/lib/transport.js');
    const ua = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const as = (userAgent) => Object.defineProperty(globalThis, 'navigator', { value: { userAgent }, configurable: true });
    try {
      as('Mozilla/5.0 (Linux; Android 15; Pixel 7 Pro) Chrome/143.0');
      expect(serialRequestOptions()).toEqual({ allowedBluetoothServiceClassIds: [SPP_UUID], filters: [{ bluetoothServiceClassId: SPP_UUID }] });
      as('Mozilla/5.0 (X11; Linux x86_64) Chrome/143.0');
      expect(serialRequestOptions()).toEqual({ allowedBluetoothServiceClassIds: [SPP_UUID] });
    } finally {
      if (ua) Object.defineProperty(globalThis, 'navigator', ua);
      else delete globalThis.navigator;
    }
  });
});
