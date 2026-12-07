// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { lc, lcs, gv, directTelegram, systemTelegram, parseFileList, Ev3, OP } from '../src/lib/ev3.js';
import { Ev3SimTransport } from '../src/lib/ev3sim.js';
import { BRICKS, brickHas } from '../src/lib/bricks/index.js';
import { featuresFor } from '../src/features/index.js';
import { toolbox } from '../src/features/blocks/toolbox.js';
import { applyBlocklyLocale } from '../src/features/blocks/blocks.js';
import { SimTransport } from '../src/lib/simulator.js';

const hex = (a) => Array.from(a, (b) => b.toString(16).padStart(2, '0')).join(' ');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('EV3 bytecode encoding (Communication Developer Kit)', () => {
  it('encodes constants and variables', () => {
    expect(lc(0)).toEqual([0x00]);
    expect(lc(-1)).toEqual([0x3f]);
    expect(lc(31)).toEqual([0x1f]);
    expect(lc(50)).toEqual([0x81, 50]);
    expect(lc(-100)).toEqual([0x81, 0x9c]);
    expect(lc(1000)).toEqual([0x82, 0xe8, 0x03]);
    expect(lc(100000)).toEqual([0x83, 0xa0, 0x86, 0x01, 0x00]);
    expect(lcs('ab')).toEqual([0x84, 0x61, 0x62, 0x00]);
    expect(gv(0)).toEqual([0x60]);
    expect(gv(4)).toEqual([0x64]);
    expect(gv(40)).toEqual([0xe1, 40]);
  });

  it('builds the SDK example telegrams', () => {
    // "play tone 1 kHz, 1 s, volume 2" from the developer kit: 0F 00 00 00 80 00 00 94 01 02 82 E8 03 82 E8 03 (without length)
    expect(hex(directTelegram(0, [OP.SOUND, lc(1), lc(2), lc(1000), lc(1000)], 0, false))).toBe('00 00 80 00 00 94 01 02 82 e8 03 82 e8 03');
    // globals header: 0x105 bytes → 05 01
    expect(hex(directTelegram(1, [], 0x105)).slice(0, 14)).toBe('01 00 00 05 01');
    expect(hex(systemTelegram(2, 0x9c, [[0x41, 0]]))).toBe('02 00 01 9c 41 00');
  });

  it('parses directory listings', () => {
    const { dirs, files } = parseFileList(`./\n../\nDemo/\n${'A'.repeat(32)} 0000012C Demo.rbf\n`);
    expect(dirs).toEqual(['Demo']);
    expect(files).toEqual([{ name: 'Demo.rbf', size: 300 }]);
  });
});

describe('EV3 client against the simulated brick', () => {
  let ev3;
  afterEach(async () => {
    await ev3?.disconnect();
    SimTransport.brick = null;
  });

  it('info, battery, motors, sensors, files, programs', async () => {
    ev3 = new Ev3(new Ev3SimTransport());
    await ev3.connect();
    expect(await ev3.getDeviceInfo()).toEqual({ name: 'EV3 (sim)', btAddress: '00:16:53:AA:BB:CC' });
    expect((await ev3.getFirmwareVersion()).firmware).toBe('V1.10E');
    expect(await ev3.getBatteryMv()).toBe(7900);
    await ev3.setBrickName('Robo');
    expect((await ev3.getDeviceInfo()).name).toBe('Robo');

    // motor D turns by 90° with a step command, A runs freely
    await ev3.resetMotorPosition(3);
    await ev3.setMotor(3, 100, 90);
    await sleep(300);
    const d = await ev3.getOutputState(3);
    expect(d.rotationCount).toBe(90);
    expect(d.runState).toBe(0);
    await ev3.setMotor(0, 50);
    await sleep(100);
    expect((await ev3.getOutputState(0)).runState).toBe(0x20);
    await ev3.stopAllMotors();
    await sleep(30);
    expect((await ev3.getOutputState(0)).runState).toBe(0);

    // the Robot Educator wiring is recognised
    const found = [];
    for (let p = 0; p < 4; p++) found.push((await ev3.detectSensor(p))[0]);
    expect(found).toEqual(['touch', 'gyro', 'colorFull', 'ultrasonic']);
    expect(await ev3.readSi(3, 0)).toBeGreaterThan(0);
    expect(await ev3.readSi(2, 0)).toBe(62); // reflected light on the white field

    // files: list, upload into the Zibrick project, read back, delete
    expect(await ev3.listFiles()).toEqual([{ name: 'Demo/Demo.rbf', size: 800 }, { name: 'Demo/Hello.rsf', size: 2400 }]);
    const data = Uint8Array.from({ length: 2000 }, (_, i) => i & 0xff);
    await ev3.uploadFile('test.rbf', data);
    expect(await ev3.listFiles('*.rbf')).toContainEqual({ name: 'Zibrick/test.rbf', size: 2000 });
    expect(await ev3.downloadFile('Zibrick/test.rbf')).toEqual(data);
    await ev3.deleteFile('Zibrick/test.rbf');
    expect((await ev3.listFiles()).map((f) => f.name)).not.toContain('Zibrick/test.rbf');

    await ev3.startProgram('Demo/Demo.rbf');
    await ev3.stopProgram();
    await expect(ev3.startProgram('Demo/Missing.rbf')).rejects.toThrow();
    expect(ev3.traffic.some((p) => p.dir === 'rx')).toBe(true);
  });
});

describe('EV3 in the UI', () => {
  it('has every tab but mailbox, and the gyro/infrared blocks', async () => {
    await applyBlocklyLocale('en');
    const can = (n) => brickHas(BRICKS.ev3, n);
    expect(featuresFor(can).map((f) => f.id)).toEqual(['drive', 'blocks', 'test', 'motors', 'controls', 'sensors', 'sound', 'files', 'brick']);
    const types = toolbox({ can }).contents.flatMap((c) => (c.contents ?? []).map((b) => b.type));
    for (const b of ['nxt_gyro', 'nxt_infrared', 'nxt_motor_rotate', 'nxt_tone', 'nxt_color_is']) expect(types).toContain(b);
    for (const b of ['nxt_mail_send', 'nxt_sound_file', 'nxt_play_sound']) expect(types).not.toContain(b);
  });
});
