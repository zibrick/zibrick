// @vitest-environment jsdom
// Cars with steering (Technic CONTROL+ sets): mixing, the simulator, calibration and turns.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { carVoice, carInput } from '../src/lib/voice.js';
import { setActivePinia, createPinia } from 'pinia';
import { joystickToCar, tracksToCar } from '../src/lib/drive.js';
import { SimBrick, SimTransport, STEER_STOP } from '../src/lib/simulator.js';
import { useConnectionStore } from '../src/stores/connection.js';
import { useDriveStore } from '../src/stores/drive.js';
import { useProgramStore } from '../src/stores/program.js';
import { ROBOTS, robotsFor } from '../src/lib/robots.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test, ms = 8000) {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error('timeout');
    await sleep(20);
  }
}

describe('car mixing', () => {
  it('joystick: y is speed, x is steering, also when reversing', () => {
    expect(joystickToCar(0, 0.1)).toEqual({ speed: 0, steer: 0 });
    expect(joystickToCar(0, 1)).toEqual({ speed: 100, steer: 0 });
    expect(joystickToCar(1, 0)).toEqual({ speed: 0, steer: 100 });
    const back = joystickToCar(0.5, -0.5);
    expect(back.speed).toBeLessThan(0);
    expect(back.steer).toBeGreaterThan(0);
  });

  it('the stick to the side drives forward and steers (sideDrive)', () => {
    const o = { sideDrive: true };
    expect(joystickToCar(-1, 0, 0.15, o)).toEqual({ speed: 50, steer: -100 });
    expect(joystickToCar(1, -0.2, 0.15, o).speed).toBeGreaterThan(0); // a little below the side: still forward
    expect(joystickToCar(0, 1, 0.15, o)).toEqual({ speed: 100, steer: 0 });
    expect(joystickToCar(0.3, -1, 0.15, o).speed).toBeLessThan(-50); // clearly down: back
    expect(joystickToCar(0, 0.1, 0.15, o)).toEqual({ speed: 0, steer: 0 });
  });

  it('two sticks: each axis on its own, both at full at once', () => {
    const o = { independent: true };
    expect(joystickToCar(-1, 1, 0.15, o)).toEqual({ speed: 100, steer: -100 });
    expect(joystickToCar(1, 0, 0.15, o)).toEqual({ speed: 0, steer: 100 }); // steering only: the car stands
    expect(joystickToCar(0.1, -0.5, 0.15, o).steer).toBe(0);
  });

  it('tank commands turn the car the same way', () => {
    expect(tracksToCar(0, 0)).toEqual({ speed: 0, steer: 0 });
    expect(tracksToCar(50, 50)).toEqual({ speed: 50, steer: 0 });
    expect(tracksToCar(-60, -60)).toEqual({ speed: -60, steer: 0 });
    // a tank turning right on the spot: full right lock, going forward
    expect(tracksToCar(50, -50)).toEqual({ speed: 50, steer: 100 });
    expect(tracksToCar(-50, 50)).toEqual({ speed: 50, steer: -100 });
    // a tank reversing with the left side faster turns counter-clockwise; a car does that
    // going backward with the wheels to the right
    const c = tracksToCar(-50, -10);
    expect(c.speed).toBe(-30);
    expect(c.steer).toBeGreaterThan(0);
  });
});

describe('simulated car', () => {
  it('steering stops at the end stops, the car turns on a circle', () => {
    const b = new SimBrick({ motors: 4 });
    b.drive = { left: 0, right: 1, dirLeft: 1, dirRight: 1, steer: 3, dirSteer: 1, turnRadius: 40 };
    b._last = performance.now() - 100;
    Object.assign(b.motors[3], { power: 100, run: 0x20 });
    for (let i = 0; i < 20; i++) {
      b._last = performance.now() - 50;
      b.step();
    }
    expect(b.motors[3].angle).toBe(STEER_STOP);
    expect(b.steerFraction()).toBe(1);
    // forward with full right lock: clockwise (heading grows)
    Object.assign(b.motors[0], { power: 50, run: 0x20 });
    Object.assign(b.motors[1], { power: 50, run: 0x20 });
    const h0 = b.robot.heading;
    b._last = performance.now() - 100;
    b.step();
    expect(b.robot.heading).toBeGreaterThan(h0);
  });
});

describe('car robots', () => {
  it('the Audi and a generic car are there for the Technic Hub', () => {
    expect(robotsFor('technichub')).toEqual(expect.arrayContaining(['audi42160', 'technicCar']));
    expect(ROBOTS.audi42160.steerMotor).toBe(3);
    expect(robotsFor('nxt')).not.toContain('audi42160');
  });
});

describe('driving a car', () => {
  let conn, drive;
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    SimTransport.brick = new SimBrick({ motors: 6 });
    SimTransport.brick.drive = { left: 0, right: 1, dirLeft: 1, dirRight: 1, steer: 3, dirSteer: 1, turnRadius: 45, wheel: 8 };
    conn = useConnectionStore();
    drive = useDriveStore();
    useProgramStore(); // with the kit store, which sets its kit's robot on the first start
    conn.setModel('technichub');
    drive.settings.robot = 'audi42160';
  });
  afterEach(async () => {
    await conn.disconnect();
    SimTransport.brick?.stop();
    SimTransport.brick = null;
  });

  it('finds the steering end stops on connect and steers to an angle', async () => {
    await conn.connect('sim');
    await until(() => drive.steering.range && !drive.steering.calibrating);
    // 90 % of the way to the simulated stops
    expect(drive.steering.range).toBeGreaterThan(STEER_STOP * 0.9 - 8);
    expect(drive.steering.range).toBeLessThan(STEER_STOP * 0.9 + 8);
    // the centre is in the middle of the stops
    expect(Math.abs(SimTransport.brick.motors[3].angle)).toBeLessThan(8);
    const h0 = SimTransport.brick.robot.heading;
    drive.setInput('test', 1, 1); // forward and right
    await sleep(900);
    expect(drive.out.left).toBeGreaterThan(0);
    expect(drive.out.right).toBeGreaterThan(0);
    expect(SimTransport.brick.steerFraction()).toBeGreaterThan(0.5);
    expect(SimTransport.brick.robot.heading).toBeGreaterThan(h0 + 0.1);
    // both drive motors turn the same way
    expect(Math.sign(SimTransport.brick.motors[0].power)).toBe(Math.sign(SimTransport.brick.motors[1].power));
    drive.setInput('test', 0, 0);
    await sleep(500);
    expect(Math.abs(SimTransport.brick.steerFraction())).toBeLessThan(0.1);
  }, 20000);

  it('voice: the car keeps going and turns while going, "stop" stops', async () => {
    await conn.connect('sim');
    await until(() => drive.steering.range && !drive.steering.calibrating);
    const h0 = SimTransport.brick.robot.heading;
    let st = carVoice(null, 'left'); // standing still: "left" drives forward with the wheels left
    let c = carInput(st, 1);
    drive.setInput('voice', c.x, c.y);
    await sleep(2500);
    expect(drive.out.left).toBeGreaterThan(0);
    expect(SimTransport.brick.robot.heading).toBeLessThan(h0 - 0.3);
    st = carVoice(st, 'forward'); // straight on
    c = carInput(st, 1);
    drive.setInput('voice', c.x, c.y);
    await sleep(800);
    expect(Math.abs(SimTransport.brick.steerFraction())).toBeLessThan(0.15);
    expect(drive.out.left).toBeGreaterThan(0);
    await drive.stopAll();
    await sleep(200);
    expect(drive.out.left).toBe(0);
  }, 20000);

  it('stops the motors when the car is stuck (power, but the wheels don\'t turn)', async () => {
    await conn.connect('sim');
    await until(() => drive.steering.range && !drive.steering.calibrating);
    drive.setInput('test', 0, 1);
    await sleep(600);
    expect(drive.stuck).toBe(false); // driving freely: the wheels turn
    conn.nxt.positionOf = () => 1234; // a wall: the drive motors stop turning
    await sleep(1400);
    expect(drive.stuck).toBe(true);
    expect(drive.out.left).toBe(0);
    drive.setInput('test', 0, -1); // driving again clears the warning
    await sleep(100);
    expect(drive.stuck).toBe(false);
  }, 20000);

  it('a block turn of 90° drives a quarter circle', async () => {
    await conn.connect('sim');
    await until(() => drive.steering.range && !drive.steering.calibrating);
    const program = useProgramStore();
    const h0 = SimTransport.brick.robot.heading;
    await program.run('api.hat(async () => { await api.turnDeg(60, 90); });');
    const turned = SimTransport.brick.robot.heading - h0;
    expect(turned).toBeGreaterThan(Math.PI / 2 - 0.3);
    expect(turned).toBeLessThan(Math.PI / 2 + 0.3);
    // and back to the middle afterwards
    await sleep(500);
    expect(Math.abs(SimTransport.brick.steerFraction())).toBeLessThan(0.1);
  }, 20000);
});
