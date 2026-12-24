// @vitest-environment jsdom
// Several robots at once: the input goes to the target robots (or each player's own),
// a program runs on one robot or on all, and "with robot N" reaches another robot.
import { describe, it, expect, beforeEach } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { useFleetStore } from '../src/stores/fleet.js';
import { useConnectionStore } from '../src/stores/connection.js';
import { useDriveStore } from '../src/stores/drive.js';
import { useProgramStore } from '../src/stores/program.js';
import { useMissionsStore } from '../src/stores/missions.js';
import { slotKey } from '../src/stores/robotSlot.js';
import { robotsFor } from '../src/lib/robots.js';
import { fieldBrick, clearField, FIELD_ROBOTS, START } from '../src/lib/simulator.js';

async function twoRobots() {
  const fleet = useFleetStore();
  await useConnectionStore(1).connect('sim');
  fleet.add('technichub');
  await fleet.conn(2).connect('sim');
  return fleet;
}

describe('fleet', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it('robot 1 keeps the old keys, robots 2–4 get their own', () => {
    expect(slotKey('drive', 1)).toBe('drive');
    expect(slotKey('drive', 3)).toBe('drive@3');
    expect(useDriveStore(1)).not.toBe(useDriveStore(2));
    expect(useDriveStore(9)).toBe(useDriveStore(1)); // a bad slot is robot 1
  });

  it('a new robot of another model keeps a robot of its own model (not the NXT kit\'s)', async () => {
    const fleet = useFleetStore();
    fleet.add('technichub');
    await new Promise((r) => setTimeout(r, 0)); // its kit store is made by a watcher
    expect(robotsFor('technichub')).toContain(fleet.drive(2).settings.robot);
  });

  it('the stick drives the target: one robot, or all', async () => {
    const fleet = await twoRobots();
    expect(fleet.many).toBe(true);
    fleet.settings.target = 2;
    fleet.input('joystick', 0, 1);
    expect(fleet.drive(2).inputs.joystick).toEqual({ x: 0, y: 1 });
    expect(fleet.drive(1).inputs.joystick?.y ?? 0).toBe(0);
    fleet.settings.target = 'all';
    fleet.input('joystick', 0, 0.5);
    expect(fleet.drive(1).inputs.joystick.y).toBe(0.5);
    expect(fleet.drive(2).inputs.joystick.y).toBe(0.5);
    // back to one robot: the other one lets go
    fleet.settings.target = 1;
    expect(fleet.drive(2).inputs.joystick?.y ?? 0).toBe(0);
  });

  it('per player: player i drives robot i; removing robots goes back to one', async () => {
    const fleet = await twoRobots();
    fleet.settings.perPlayer = true;
    expect(fleet.playerSlot(0)).toBe(1);
    expect(fleet.playerSlot(1)).toBe(2);
    expect(fleet.playerSlot(2)).toBe(null);
    fleet.inputTo(2, 'gamepad', 1, 0);
    expect(fleet.drive(2).inputs.gamepad.x).toBe(1);
    await fleet.remove(2);
    expect(fleet.many).toBe(false);
    expect(fleet.settings.perPlayer).toBe(false);
  });

  it('a program runs on all robots, holds each, and reaches robot N', async () => {
    const fleet = await twoRobots();
    const program = useProgramStore();
    const seen = [];
    const vh = fleet.conn(2).nxt;
    const set = vh.setMotor.bind(vh);
    vh.setMotor = (port, power) => (seen.push([port, power]), set(port, power));
    let locked = null;
    await program.run(
      `api.hat(async () => { await api.withRobot(2, async (api) => { await api.motor(1, 60); }); });`,
      () => {},
      { slots: [1] },
    );
    expect(seen[0]).toEqual([1, 60]);
    expect(fleet.drive(2).lockedBy).toBe(null); // let go at the end
    // on both: robot 2 runs its own copy
    seen.length = 0;
    const run = program.run(`api.hat(async () => { await api.motor(0, 30); await api.wait(5); });`, () => {}, { slots: [1, 2] });
    await new Promise((r) => setTimeout(r, 50));
    locked = [fleet.drive(1).lockedBy, fleet.drive(2).lockedBy];
    fleet.drive(2).stopAll(); // Stop on robot 2 stops the program
    await run;
    expect(locked.every(Boolean)).toBe(true);
    expect(seen[0]).toEqual([0, 30]);
    expect(program.running).toBe(false);
    // a robot that isn't there: an error in the output
    await program.run(`api.hat(async () => { await api.withRobot(4, async () => {}); });`);
    expect(program.output.some((o) => o.kind === 'error')).toBe(true);
  });
});

describe('several robots on the simulator field', () => {
  beforeEach(() => clearField());

  it('each robot has its own body, start place and motors', () => {
    const a = fieldBrick(1);
    const b = fieldBrick(2, 6);
    expect(a).not.toBe(b);
    expect(b.robot).toMatchObject(START[2]);
    expect(fieldBrick(2, 4)).toBe(b); // enough motors: the same body
    const bigger = fieldBrick(1, 6); // more motors: a new body in the same place
    expect(bigger).not.toBe(a);
    expect(FIELD_ROBOTS.get(1)).toBe(bigger);
  });

  it('robots bump into each other, can back away, and the ultrasonic sensor sees them', () => {
    const a = fieldBrick(1);
    const b = fieldBrick(2);
    a.running = b.running = true;
    Object.assign(a.robot, { x: 60, y: 100, heading: 0 });
    Object.assign(b.robot, { x: 100, y: 100, heading: Math.PI });
    expect(a.wallDistance()).toBeLessThan(30); // 40 cm between centres, minus the bodies
    // robot 1 drives into robot 2: it stops touching it
    a.drive = { left: 1, right: 2, dirLeft: 1, dirRight: 1 };
    for (const m of [a.motors[1], a.motors[2]]) Object.assign(m, { run: 1, power: 100 });
    for (let i = 0; i < 100; i++) {
      a._last = performance.now() - 50;
      a.step();
    }
    expect(b.robot.x - a.robot.x).toBeGreaterThanOrEqual(17.9);
    expect(a.bumped).toBe(true);
    // backwards: free to go
    const x = a.robot.x;
    for (const m of [a.motors[1], a.motors[2]]) m.power = -100;
    a._last = performance.now() - 50;
    a.step();
    expect(a.robot.x).toBeLessThan(x);
  });

  it('two simulated robots in the app drive apart', async () => {
    setActivePinia(createPinia());
    localStorage.clear();
    const fleet = useFleetStore();
    await useConnectionStore(1).connect('sim');
    fleet.add('nxt');
    await fleet.conn(2).connect('sim');
    expect(FIELD_ROBOTS.get(1)).not.toBe(FIELD_ROBOTS.get(2));
    expect(FIELD_ROBOTS.get(2).running).toBe(true);
    await fleet.conn(2).disconnect();
    expect(FIELD_ROBOTS.get(2).running).toBe(false);
  });

  it('a mission puts robot 1 of the field at its start', async () => {
    setActivePinia(createPinia());
    localStorage.clear();
    await useConnectionStore(1).connect('sim');
    const missions = useMissionsStore();
    missions.start('turn');
    expect(missions.currentId).toBe('turn');
    expect(FIELD_ROBOTS.get(1).robot).toMatchObject({ x: 60, y: 140 });
    missions.stop();
  });
});
