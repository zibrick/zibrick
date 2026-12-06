// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { TechnicMoveHub, MoveSimTransport, MOVE_REQ, MOVE_LIGHTS } from '../src/lib/technicmove.js';
import { SimTransport } from '../src/lib/simulator.js';
import { BRICKS, brickHas } from '../src/lib/bricks/index.js';
import { ROBOTS } from '../src/lib/robots.js';

const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('Technic Move Hub messages (as Pybricks and BrickController2 send them)', () => {
  it('PLAYVM drive and calibration frames, lights', () => {
    expect(hex(MOVE_REQ.drive(50, -30))).toBe('0d 00 81 36 11 51 00 03 00 32 e2 00 00');
    expect(hex(MOVE_REQ.drive(0, 0, MOVE_LIGHTS.CAL_1))).toBe('0d 00 81 36 11 51 00 03 00 00 00 10 00');
    expect(hex(MOVE_REQ.lights(0b001001, 100))).toBe('09 00 81 35 11 51 00 09 64');
  });
});

describe('Technic Move Hub on the simulator', () => {
  beforeEach(() => (SimTransport.brick = null));

  it('connects, calibrates, drives the car, drives a motor by degrees', async () => {
    const tr = new MoveSimTransport();
    const hub = new TechnicMoveHub(tr);
    await hub.connect();
    expect(hub._motorPort(0)).toBe(0x32);
    expect(await hub.calibrateCar()).toBe(true);
    await hub.carDrive(60, 50);
    await sleep(400);
    const w = tr.sim.world;
    expect(w.motors[1].power).toBe(60);
    expect(w.motors[0].power).toBe(-60);
    expect(w.motors[2].angle).toBeGreaterThan(20); // the wheels turned right
    expect(hub.positionOf(1)).not.toBeNull();
    await hub.stopAllMotors();
    expect(w.motors[1].run).toBe(0);
    await hub.setMotor(1, 50, 90);
    expect((await hub.getOutputState(1)).runState).toBe(0x20);
    await hub.disconnect();
  });

  it('model and the Porsche', () => {
    expect(brickHas(BRICKS.technicmove, ['motors', 'tacho', 'turn'])).toBe(true);
    expect(brickHas(BRICKS.technicmove, 'sensors')).toBe(false);
    expect(ROBOTS.porsche42176).toMatchObject({ brick: 'technicmove', steerMotor: 2 });
  });
});

describe('Technic Move Hub through the app', () => {
  it('connect calibrates on the hub, the joystick drives and steers by PLAYVM', async () => {
    const { setActivePinia, createPinia } = await import('pinia');
    const { useConnectionStore } = await import('../src/stores/connection.js');
    const { useDriveStore } = await import('../src/stores/drive.js');
    const { useProgramStore } = await import('../src/stores/program.js');
    localStorage.clear();
    setActivePinia(createPinia());
    const conn = useConnectionStore();
    const drive = useDriveStore();
    useProgramStore();
    SimTransport.brick = null;
    await conn.setModel('technicmove');
    expect(drive.settings.robot).toBe('porsche42176');
    await conn.connect('sim');
    const hub = conn.nxt;
    for (let i = 0; i < 200 && (!hub.calibrated || drive.steering.calibrating); i++) await sleep(20);
    expect(hub.calibrated).toBe(true);
    drive.setInput('joystick', 0.6, 1);
    for (let i = 0; i < 100 && !(hub._car.speed > 0); i++) await sleep(20);
    expect(hub._car.speed).toBeGreaterThan(0);
    expect(hub._car.steer).toBeGreaterThan(0);
    drive.stopAll();
    await sleep(200);
    expect(hub._car.speed).toBe(0);
    await conn.disconnect();
    SimTransport.brick?.stop?.();
    SimTransport.brick = null;
  }, 20000);
});
