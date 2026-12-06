import { describe, it, expect } from 'vitest';
import { REQ, PoweredUpHub, TechnicSimTransport, DuploSimTransport, IO } from '../src/lib/lwp3.js';
import { DuploTrain, duploPower, DUPLO_MIN_POWER } from '../src/lib/duplotrain.js';
import { SimTransport } from '../src/lib/simulator.js';
import { BRICKS, brickHas, brickCanProgram } from '../src/lib/bricks/index.js';

const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('DUPLO train', () => {
  it('speaker sound command as node-poweredup sends it', () => {
    expect(hex(REQ.direct(1, 1, [9]))).toBe('08 00 81 01 11 51 01 09'); // horn
  });
  it('drives straight on the field, plays sounds, sees colors', async () => {
    SimTransport.brick = null;
    const tr = new DuploSimTransport();
    const train = new DuploTrain(tr);
    await train.connect();
    expect(train.devices.get(0x12).io).toBe(IO.DUPLO_COLOR);
    expect(await train.detectSensor(0)).toEqual(['colorFull']);
    const start = { ...SimTransport.brick.robot };
    await train.setMotor(0, 80);
    await sleep(400);
    await train.setMotor(0, 0);
    const r = SimTransport.brick.robot;
    expect(r.x).toBeGreaterThan(start.x + 3);
    expect(r.heading).toBeCloseTo(start.heading);
    await train.playSound(4);
    await sleep(20);
    expect(tr.sim.sound).toBe(9);
    expect([9, 255]).toContain(await train.readSensor(0, 0));
    await train.disconnect();
  });
  it('the model has no turning: no turn blocks, no second side', () => {
    const b = BRICKS.duplotrain;
    expect(brickHas(b, 'motors')).toBe(true);
    expect(brickHas(b, 'turn')).toBe(false);
    expect(brickHas(BRICKS.nxt, 'turn')).toBe(true);
    expect(brickCanProgram(BRICKS.spike, 'turn')).toBe(true);
  });
});

describe('Technic Hub tilt sensor', () => {
  it('reports the heading from the simulated field', async () => {
    SimTransport.brick = null;
    const hub = new PoweredUpHub(new TechnicSimTransport(), { kind: 'technichub', motorPortIds: [0, 1, 2, 3], sensorPortIds: [0, 1, 2, 3] });
    await hub.connect();
    SimTransport.brick.robot.heading = Math.PI / 2;
    await sleep(150);
    expect(hub.tilt.yaw).toBe(90);
    expect(hub.tilt.roll).toBe(0);
    await hub.disconnect();
  });
});

describe('DUPLO motor power', () => {
  it('starts at the power the real train needs, keeps 0 and full', () => {
    expect(duploPower(0)).toBe(0);
    expect(duploPower(19)).toBeGreaterThanOrEqual(DUPLO_MIN_POWER);
    expect(duploPower(-19)).toBeLessThanOrEqual(-DUPLO_MIN_POWER);
    expect(duploPower(100)).toBe(100);
    expect(duploPower(35)).toBeGreaterThan(duploPower(19));
  });
});
