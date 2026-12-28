import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { rcxFrame, RcxReader, rcxPower, parseSrec, Rcx, RcxSimTransport, OP, TOGGLE } from '../src/lib/rcx.js';
import { BRICKS, CONTRACT } from '../src/lib/bricks/index.js';
import { clearField } from '../src/lib/simulator.js';

describe('RCX framing', () => {
  it('frames a message with complements and a checksum', () => {
    expect(Array.from(rcxFrame([0x10]))).toEqual([0x55, 0xff, 0x00, 0x10, 0xef, 0x10, 0xef]);
    expect(Array.from(rcxFrame([0x13, 0x01, 0x02, 0x07]))).toEqual([0x55, 0xff, 0x00, 0x13, 0xec, 0x01, 0xfe, 0x02, 0xfd, 0x07, 0xf8, 0x1d, 0xe2]);
  });

  it('reads a reply split over chunks and skips the echo of the command', () => {
    const got = [];
    const r = new RcxReader((op) => (op === 0xcf ? 3 : 0), (m) => got.push(Array.from(m)));
    const echo = rcxFrame([0x30]);
    const reply = rcxFrame([0xcf, 0x10, 0x22]);
    const all = [...echo, ...reply];
    r.push(all.slice(0, 6));
    r.push(all.slice(6, 12));
    r.push(all.slice(12));
    expect(got).toEqual([[0xcf, 0x10, 0x22]]);
  });

  it('drops a reply with a bad checksum', () => {
    const got = [];
    const r = new RcxReader(() => 1, (m) => got.push(m));
    const f = rcxFrame([0xef]);
    f[5] ^= 1;
    f[6] ^= 1;
    r.push(f);
    expect(got).toEqual([]);
  });

  it('maps power to 8 steps', () => {
    expect(rcxPower(0)).toEqual({ on: false, dir: 1, level: 0 });
    expect(rcxPower(100)).toEqual({ on: true, dir: 1, level: 7 });
    expect(rcxPower(-50)).toEqual({ on: true, dir: -1, level: 3 });
    expect(rcxPower(5).level).toBe(0);
  });

  it('parses S-records', () => {
    const { data, start } = parseSrec('S00600004844521B\nS10780000102030468\nS9038000\n');
    expect(Array.from(data)).toEqual([1, 2, 3, 4]);
    expect(start).toBe(0x8000);
    expect(() => parseSrec('hello')).toThrow();
  });
});

describe('RCX on the simulator', () => {
  let rcx;
  beforeEach(async () => {
    rcx = new Rcx(new RcxSimTransport());
    await rcx.connect();
  });
  afterEach(async () => {
    await rcx.disconnect();
    clearField();
  });

  it('meets the contract of its features', () => {
    for (const f of BRICKS.rcx.features) for (const m of CONTRACT[f] ?? []) expect(typeof rcx[m], `${f}: ${m}`).toBe('function');
  });

  it('drives motors with few commands and toggles the opcode bit', async () => {
    const t = rcx.t;
    await rcx.setMotor(0, 100);
    await rcx.setMotor(2, -100);
    expect(t.world.motors[0].power).toBe(100);
    expect(t.world.motors[2].power).toBe(-100);
    const sent = rcx.traffic.filter((x) => x.dir === 'tx').length;
    await rcx.setMotor(0, 100); // nothing changed: nothing sent
    expect(rcx.traffic.filter((x) => x.dir === 'tx').length).toBe(sent);
    const ops = rcx.traffic.filter((x) => x.dir === 'tx').map((x) => parseInt(x.hex.split(' ')[3], 16));
    expect(ops.some((o) => o & TOGGLE)).toBe(true);
    await rcx.stopAllMotors();
    expect(t.world.motors[0].power).toBe(0);
  });

  it('reads battery, sensors and versions', async () => {
    expect(await rcx.getBatteryMv()).toBe(8720);
    expect(await BRICKS.rcx.sensorDrivers.temperature.read(rcx, 0)).toMatchObject({ value: 21.5 });
    expect((await BRICKS.rcx.sensorDrivers.touch.read(rcx, 1)).value).toBe(0);
    expect(await rcx.getFirmwareVersion()).toEqual({ firmware: '3.09', protocol: 'ROM 3.01' });
  });

  it('writes a firmware block by block', async () => {
    const lines = ['S00600004844521B'];
    for (let a = 0x8000; a < 0x8000 + 500; a += 16) {
      const bytes = [16 + 3, a >> 8, a & 0xff, ...Array(16).fill(0xaa)];
      const sum = ~bytes.reduce((x, y) => x + y, 0) & 0xff;
      lines.push('S1' + [...bytes, sum].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase());
    }
    lines.push('S9038000');
    const seen = [];
    await rcx.uploadFirmware(lines.join('\n'), (a, b) => seen.push([a, b]));
    expect(seen.at(-1)).toEqual([512, 512]);
    expect(seen.length).toBe(3);
    expect(rcx.t.firmware).toBe(true);
  }, 20000);
  it('settings, programs on the brick, messages, the datalog', async () => {
    await rcx.setRange(false);
    await rcx.setPowerDown(30);
    await rcx.runProgram(3);
    await rcx.sendMessage(7);
    expect(rcx.t.settings).toMatchObject({ range: 0, powerDown: 30, program: 2, task: 0, message: 7 });
    await rcx.stopPrograms();
    expect(rcx.t.settings.task).toBeNull();
    const seen = [];
    const log = await rcx.readDatalog((a, b) => seen.push([a, b]));
    expect(log.length).toBe(60);
    expect(log[0]).toEqual({ kind: 'sensor', n: 2, value: 40 });
    expect(log[1]).toEqual({ kind: 'timer', n: 0, value: 5 });
    expect(seen.map((x) => x[0])).toEqual([50, 60]);
  });
});

describe('RCX datalog as text', async () => {
  const { datalogText } = await import('../src/lib/rcx.js');
  it('writes lines like nqc -datalog_full', () => {
    expect(datalogText([{ kind: 'sensor', n: 1, value: 45 }, { kind: 'variable', n: 3, value: -2 }, { kind: 'timer', n: 0, value: 7 }, { kind: 'watch', n: 0, value: 90 }]))
      .toBe('Sensor 1: 45\nVariable 3: -2\nTimer 0: 7\nWatch: 90\n');
    expect(datalogText([])).toBe('');
  });
});
