// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { BRICKS, CONTRACT, registerBrick, brickHas } from '../src/lib/bricks/index.js';
import { sensorDriver } from '../src/lib/sensors.js';
import { ROBOTS, robotsFor } from '../src/lib/robots.js';
import { KITS, kitsFor } from '../src/lib/kits.js';
import { featuresFor } from '../src/features/index.js';
import { toolbox, BLOCK_NEEDS } from '../src/features/blocks/toolbox.js';
import { applyBlocklyLocale } from '../src/features/blocks/blocks.js';

// a made-up model with motors and a touch sensor only
const TOY = { motorPorts: ['A', 'B'], sensorPorts: 2, sensors: ['none', 'touch'], features: ['motors', 'sensors'], transports: {}, create: () => ({}) };
afterEach(() => delete BRICKS.toy);

const blockTypes = (tb) => tb.contents.flatMap((c) => (c.contents ?? []).map((b) => b.type));

describe('brick models', () => {
  it('every model implements the client methods of its features', () => {
    for (const brick of Object.values(BRICKS)) {
      const client = brick.create({});
      for (const group of ['always', ...brick.features]) {
        for (const m of CONTRACT[group] ?? []) expect(typeof client[m], `${brick.id}: ${group}.${m}`).toBe('function');
      }
    }
  });

  it('declares only known sensors, features and transports', () => {
    for (const brick of Object.values(BRICKS)) {
      for (const s of brick.sensors) expect(sensorDriver(brick, s), `${brick.id}: ${s}`).toBeTruthy();
      for (const f of brick.features) expect(Object.keys(CONTRACT).concat('sensors'), f).toContain(f);
      expect(Object.keys(brick.transports).length).toBeGreaterThan(0);
    }
  });

  it('brickHas understands features, sensors and lists', () => {
    const nxt = BRICKS.nxt;
    expect(brickHas(nxt, 'files')).toBe(true);
    expect(brickHas(nxt, 'sensor:ultrasonic')).toBe(true);
    expect(brickHas(nxt, ['motors', 'sensor:touch'])).toBe(true);
    expect(brickHas(nxt, 'sensor:gyro')).toBe(false);
    expect(brickHas(nxt, undefined)).toBe(true);
  });
});

describe('UI follows the model (nothing it cannot do)', () => {
  it('NXT keeps every tab, a smaller model loses the ones it cannot use', () => {
    registerBrick('toy', TOY);
    const ids = (b) => featuresFor((need) => brickHas(BRICKS[b], need)).map((f) => f.id);
    expect(ids('nxt')).toEqual(['drive', 'blocks', 'test', 'motors', 'controls', 'sensors', 'sound', 'files', 'mailbox', 'screen', 'brick']);
    expect(ids('toy')).toEqual(['drive', 'blocks', 'test', 'motors', 'controls', 'sensors', 'brick']);
  });

  it('toolbox drops blocks and emptied categories', async () => {
    await applyBlocklyLocale('en');
    registerBrick('toy', TOY);
    const can = (need) => brickHas(BRICKS.toy, need);
    for (const icons of [false, true]) {
      const all = blockTypes(toolbox({ icons }));
      const toy = blockTypes(toolbox({ icons, can }));
      expect(all).toContain('nxt_tone');
      for (const type of toy) expect(can(BLOCK_NEEDS[type]), type).toBe(true);
      expect(toy).toContain('nxt_touch');
      expect(toy).not.toContain('nxt_mail_send');
      expect(toy).not.toContain('nxt_distance');
      expect(toy).not.toContain('nxt_tone');
      // "if touch" stays, an "if distance < 20" preset would not
      for (const c of toolbox({ icons, can }).contents) if (c.contents) expect(c.contents.length).toBeGreaterThan(0);
    }
    // full NXT: only the blocks of other models are left out
    expect(blockTypes(toolbox({ can: (n) => brickHas(BRICKS.nxt, n) }))).toEqual(
      blockTypes(toolbox()).filter((b) => !['nxt_play_sound', 'nxt_gyro', 'nxt_infrared', 'nxt_beacon', 'nxt_beacon_seen', 'nxt_ir_button', 'nxt_with_robot', 'nxt_matrix_image', 'nxt_matrix_draw', 'nxt_strafe'].includes(b)),
    );
  });

  it('robots and kits are listed per model', () => {
    registerBrick('toy', TOY);
    expect(robotsFor('nxt')).toEqual(Object.keys(ROBOTS).filter((id) => ROBOTS[id].brick === 'nxt' || ROBOTS[id].brick == null));
    expect(robotsFor('toy')).toEqual(['custom']); // the only model-independent robot
    expect(kitsFor('nxt')).toEqual(Object.keys(KITS).filter((id) => KITS[id].brick === 'nxt' || KITS[id].brick == null));
    expect(kitsFor('toy')).toEqual(['other']);
  });
});

describe('stores follow the model', () => {
  it('ports, motors and robot switch with the model; NXT setup comes back', async () => {
    const { setActivePinia, createPinia } = await import('pinia');
    const { useConnectionStore } = await import('../src/stores/connection.js');
    const { useMotorsStore } = await import('../src/stores/motors.js');
    const { useSensorsStore } = await import('../src/stores/sensors.js');
    const { useDriveStore } = await import('../src/stores/drive.js');
    localStorage.clear();
    setActivePinia(createPinia());
    registerBrick('toy', TOY);
    const conn = useConnectionStore();
    const motors = useMotorsStore();
    const sensors = useSensorsStore();
    const drive = useDriveStore();
    const tick = () => new Promise((r) => setTimeout(r));

    expect(motors.motors.map((m) => m.name)).toEqual(['A', 'B', 'C']);
    await sensors.configure(3, 'ultrasonic');
    expect(sensors.settings.ports).toEqual(['none', 'none', 'none', 'ultrasonic']);

    await conn.setModel('toy');
    await tick();
    expect(conn.can('files')).toBe(false);
    expect(motors.motors.map((m) => m.name)).toEqual(['A', 'B']);
    expect(sensors.settings.ports).toEqual(['none', 'none']);
    expect(sensors.allowed('ultrasonic')).toBe(false);
    expect(drive.settings.robot).toBe('custom');

    await conn.setModel('nxt');
    await tick();
    expect(sensors.settings.ports).toEqual(['none', 'none', 'none', 'ultrasonic']);
    expect(motors.motors).toHaveLength(3);
  });
});

describe('Mi Robot Builder', async () => {
  const { miPacket, isValidPacket, PACKETS, powerToByte, MiRobot, toHex } = await import('../src/lib/mirobot.js');

  it('builds packets like the reference controller', () => {
    expect(toHex(PACKETS.connect())).toBe('55 01 01 00 ' + '00 '.repeat(14) + '55 aa');
    // left byte 200, right byte 60 → checksum a1
    const p = miPacket([0x55, 0x02, 0x02, 0x00, 200, 0x00, 60]);
    expect(p[18]).toBe(0xa1);
    expect(isValidPacket(p)).toBe(true);
    expect(toHex(PACKETS.drive(0, 0)).slice(0, 23)).toBe('55 02 02 00 80 00 80 00');
    expect(PACKETS.drive(0, 0)[18]).toBe(0x55);
    expect(PACKETS.sound(1)[18]).toBe(0x56);
    expect(PACKETS.volume(100)[4]).toBe(15);
    expect(PACKETS.pidAngle(50, 30)[18]).toBe(0x79);
    expect(PACKETS.pidSpeed(40, 20)[18]).toBe(0x6f);
    expect([powerToByte(-100), powerToByte(0), powerToByte(100), powerToByte(500)]).toEqual([1, 128, 255, 255]);
  });

  it('sends both wheels of one drive step as one packet, stops twice', async () => {
    const sent = [];
    const fake = { open: async () => {}, close: async () => {}, send: async (p) => sent.push(toHex(p)), name: 'Mi' };
    const mi = new MiRobot(fake);
    await mi.connect();
    await Promise.all([mi.setMotor(0, 100), mi.setMotor(1, -100)]);
    const drives = sent.filter((h) => h.startsWith('55 02 02 00'));
    expect(drives).toHaveLength(1);
    expect(drives[0].slice(12, 23)).toBe('ff 00 01 00');
    sent.length = 0;
    await mi.stopAllMotors();
    expect(sent.filter((h) => h.startsWith('55 02 02 00 80 00 80'))).toHaveLength(2);
    expect(mi.traffic.length).toBeGreaterThan(3);
    await mi.disconnect();
  });

  it('shows only what the Rover can do', () => {
    const can = (need) => brickHas(BRICKS.mirobot, need);
    expect(featuresFor(can).map((f) => f.id)).toEqual(['drive', 'blocks', 'test', 'motors', 'controls', 'sound', 'brick']);
    expect(robotsFor('mirobot')).toEqual(['mirover', 'mibalance', 'custom']);
    const types = blockTypes(toolbox({ can }));
    expect(types).toContain('nxt_play_sound');
    expect(types).toContain('nxt_motor_on');
    expect(types).not.toContain('nxt_motor_rotate');
    expect(types).not.toContain('nxt_tone');
    expect(blockTypes(toolbox({ can: (n) => brickHas(BRICKS.nxt, n) }))).not.toContain('nxt_play_sound');
  });
});

describe('robot per model', () => {
  it('each model gets its own robot back', async () => {
    const { setActivePinia, createPinia } = await import('pinia');
    const { useConnectionStore } = await import('../src/stores/connection.js');
    const { useDriveStore } = await import('../src/stores/drive.js');
    localStorage.clear();
    setActivePinia(createPinia());
    const conn = useConnectionStore();
    const drive = useDriveStore();
    const tick = () => new Promise((r) => setTimeout(r));
    drive.settings.robot = 'robogator';
    await tick();
    drive.settings.wiring = { left: 1, right: 2, actionMotor: 0, dirLeft: -1, dirRight: 1 };
    await conn.setModel('mirobot');
    await tick();
    expect(drive.settings.robot).toBe('mirover');
    drive.settings.robot = 'mibalance';
    await tick();
    await conn.setModel('nxt');
    await tick();
    expect(drive.settings.robot).toBe('robogator');
    expect(drive.settings.wiring?.dirLeft).toBe(-1);
    await conn.setModel('mirobot');
    await tick();
    expect(drive.settings.robot).toBe('mibalance');
  });
});

describe('SPIKE: programs run on the hub, no live control', () => {
  it('shows no Drive / Motors tabs, but blocks for what a hub program can do', async () => {
    const { brickCanProgram } = await import('../src/lib/bricks/index.js');
    const spike = BRICKS.spike;
    const ids = featuresFor((need) => brickHas(spike, need)).map((f) => f.id);
    expect(ids).toEqual(['blocks', 'test', 'sensors', 'brick']);
    await applyBlocklyLocale('en');
    const types = blockTypes(toolbox({ can: (need) => brickCanProgram(spike, need) }));
    for (const ty of ['nxt_drive_for', 'nxt_motor_rotate', 'nxt_touch', 'nxt_distance', 'nxt_color_is', 'nxt_tone']) expect(types).toContain(ty);
    for (const ty of ['nxt_battery', 'nxt_mail_send', 'nxt_sound_file', 'nxt_play_sound', 'nxt_gyro', 'nxt_sound_level']) expect(types).not.toContain(ty);
  });
});
