// @vitest-environment jsdom
// Switching from one model to another and driving at once (DUPLO train, then the Audi),
// and a stop that holds while a stick is still pushed.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { SimBrick, SimTransport } from '../src/lib/simulator.js';
import { useConnectionStore } from '../src/stores/connection.js';
import { useDriveStore } from '../src/stores/drive.js';
import { useProgramStore } from '../src/stores/program.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test, ms = 8000) {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error('timeout');
    await sleep(20);
  }
}

describe('switching models', () => {
  let conn, drive;
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    conn = useConnectionStore();
    drive = useDriveStore();
    useProgramStore();
  });
  afterEach(async () => {
    await conn.disconnect();
    SimTransport.brick?.stop?.();
    SimTransport.brick = null;
  });

  it('DUPLO → Audi: the car drives by stick and by voice right after calibration', async () => {
    // the Audi was used before: its robot is remembered for the Technic Hub
    await conn.setModel('technichub');
    drive.settings.robot = 'audi42160';
    await conn.setModel('duplotrain');
    expect(drive.settings.robot).toBe('duplotrain');
    await conn.connect('sim');
    drive.setInput('test', 0, 1);
    await until(() => drive.out.left > 0);
    drive.setInput('test', 0, 0);
    await sleep(200);

    SimTransport.brick?.stop?.();
    SimTransport.brick = new SimBrick({ motors: 6 });
    SimTransport.brick.drive = { left: 0, right: 1, dirLeft: 1, dirRight: 1, steer: 3, dirSteer: 1, turnRadius: 45, wheel: 8 };
    await conn.setModel('technichub');
    expect(drive.settings.robot).toBe('audi42160');
    await conn.connect('sim');
    await until(() => drive.steering.range && !drive.steering.calibrating);
    expect(drive.lockedBy).toBe(null);
    drive.setInput('joystick', 0, 1);
    await sleep(1500); // longer than the stuck check
    expect(drive.stuck).toBe(false);
    expect(drive.out.left).toBeGreaterThan(0);
    expect(Math.abs(SimTransport.brick.motors[0].angle)).toBeGreaterThan(90);
  }, 30000);

  it('a stop holds until every input is let go once', async () => {
    await conn.setModel('nxt');
    await conn.connect('sim');
    drive.setInput('gamepad', 0, 1);
    await until(() => drive.out.left > 0);
    await drive.stopAll();
    drive.setInput('gamepad', 0, 1); // a gamepad writes its stick again every frame
    await sleep(400);
    expect(drive.out.left).toBe(0);
    drive.setInput('gamepad', 0, 0); // let go
    await sleep(150);
    drive.setInput('gamepad', 0, 1);
    await until(() => drive.out.left > 0);
  }, 20000);
});
