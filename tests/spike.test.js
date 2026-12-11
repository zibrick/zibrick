// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import * as Blockly from 'blockly/core';
import { cobsEncode, cobsDecode, pack, unpack, crc32, FrameReader, parseDevices, Spike, MSG, toHex } from '../src/lib/spike.js';
import { SpikeSimTransport } from '../src/lib/spikesim.js';
import { FIELD_ROBOTS, clearField } from '../src/lib/simulator.js';
import { compilePython } from '../src/features/blocks/python.js';
import { applyBlocklyLocale, setBlockPorts } from '../src/features/blocks/blocks.js';
import { BRICKS } from '../src/lib/bricks/index.js';

const hex = (s) => Uint8Array.from(s.match(/../g).map((h) => parseInt(h, 16)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// expected values computed with the Python code of LEGO's examples (cobs.py, crc.py)
describe('SPIKE framing', () => {
  it('packs like LEGO’s example', () => {
    expect(toHex(pack(Uint8Array.of(0x00)))).toBe('00 00 02');
    expect(toHex(pack(Uint8Array.of(0x1e, 0, 5)))).toBe('07 1d 07 06 02');
    const long = Uint8Array.from({ length: 200 }, (_, i) => i);
    expect(toHex(pack(long)).replace(/ /g, '').slice(0, 24)).toBe('0054a8fc0007060504' + '0b0a09');
  });

  it('round-trips any bytes, including long blocks and delimiters', () => {
    for (const len of [0, 1, 2, 83, 84, 85, 170, 300]) {
      const data = Uint8Array.from({ length: len }, (_, i) => (i * 7) % 256);
      expect([...cobsDecode(cobsEncode(data))]).toEqual([...data]);
      const frame = pack(data);
      expect(frame.slice(0, -1).includes(0x02)).toBe(false);
      expect([...unpack(frame)]).toEqual([...data]);
      expect([...unpack(Uint8Array.from([0x01, ...frame]))]).toEqual([...data]); // priority byte
    }
  });

  it('reassembles frames split over notifications', () => {
    const got = [];
    const reader = new FrameReader((m) => got.push(toHex(m)));
    const a = pack(Uint8Array.of(1, 2, 3, 4, 5));
    const b = pack(Uint8Array.of(0x21, 0x41, 0));
    const all = Uint8Array.from([...a, ...b]);
    reader.push(all.slice(0, 3));
    reader.push(all.slice(3, 9));
    reader.push(all.slice(9));
    expect(got).toEqual(['01 02 03 04 05', '21 41 00']);
  });

  it('CRC-32 pads to 4 bytes and chains like binascii.crc32', () => {
    const enc = new TextEncoder();
    const prog = enc.encode(
      'import runloop\nfrom hub import light_matrix\nprint("Console message from hub.")\nasync def main():\n    await light_matrix.write("Hello, world!")\nrunloop.run(main())',
    );
    expect(crc32(prog)).toBe(2701982421);
    expect(crc32(enc.encode('abc'))).toBe(2807916624);
    expect(crc32(enc.encode('defgh'), crc32(enc.encode('abcd')))).toBe(2110256095);
  });

  it('parses device notifications', () => {
    const d = parseDevices(hex('0057' + '0a01310a00e803320f000000' + '0d02f401' + '0c0309' + 'ff03' + '0004' + '0004' + '0b0464' + '01'));
    expect(d.battery).toBe(87);
    expect(d.ports[1]).toMatchObject({ kind: 'motor', absolute: 10, power: 1000, speed: 50, position: 15 });
    expect(d.ports[2]).toEqual({ kind: 'distance', mm: 500 });
    expect(d.ports[3]).toMatchObject({ kind: 'color', color: 9, rgb: [1023, 1024, 1024] });
    expect(d.ports[4]).toEqual({ kind: 'force', force: 100, pressed: true });
  });
});

describe('SPIKE hub (simulated)', () => {
  let hub;
  afterEach(async () => {
    await hub?.disconnect();
    clearField();
  });

  it('connects, reads telemetry and detects what is plugged in', async () => {
    hub = new Spike(new SpikeSimTransport());
    await hub.connect();
    expect(hub.info.maxPacket).toBe(20);
    expect(await hub.getFirmwareVersion()).toBe('1.0.7');
    expect((await hub.getDeviceInfo()).name).toBe('SPIKE (sim)');
    await sleep(450);
    expect(await hub.getBatteryPct()).toBeGreaterThan(50);
    expect(await hub.detectSensor(2)).toEqual(['ultrasonic']);
    expect(await hub.detectSensor(3)).toEqual(['colorFull', 'lightActive']);
    expect(await hub.detectSensor(4)).toEqual(['touch']);
    expect(await hub.detectSensor(0)).toEqual(['motorAngle']);
    expect(await hub.detectSensor(5)).toEqual([]);
    await hub.setBrickName('Robo');
    expect((await hub.getDeviceInfo()).name).toBe('Robo');
  });

  it('uploads a program in chunks with a running CRC, starts and stops it', async () => {
    const transport = new SpikeSimTransport();
    hub = new Spike(transport);
    await hub.connect();
    const states = [];
    hub.onprogram = (running) => states.push(running);
    const console = [];
    hub.onconsole = (text) => console.push(text);
    const code = 'print("hi")\n' + '# filler line\n'.repeat(30); // > several 100-byte chunks
    await hub.runPython(code);
    expect(transport.sim.slots.get(19).code).toBe(code);
    expect(transport.sim.slots.get(19).name).toBe('program.py');
    await sleep(30);
    expect(states).toEqual([true]);
    expect(console.length).toBe(1);
    await hub.stopHubProgram();
    await sleep(30);
    expect(states).toEqual([true, false]);
    expect(hub.programRunning).toBe(false);
  });

  it('refuses to start a program whose upload was corrupted', async () => {
    const transport = new SpikeSimTransport();
    hub = new Spike(transport);
    await hub.connect();
    const handle = transport.sim.handle.bind(transport.sim);
    // a byte of the first chunk's payload changes on the way
    transport.sim.handle = (m) => handle(m[0] === MSG.TRANSFER_CHUNK_REQ ? Uint8Array.from(m, (b, i) => (i === 10 ? b ^ 0x10 : b)) : m);
    await expect(hub.runPython('print("x")\n'.repeat(20))).rejects.toThrow();
  });

  it('simulated hub lets block programs drive the field robot', async () => {
    hub = new Spike(new SpikeSimTransport());
    await hub.connect();
    expect(hub.runsBlocksLocally).toBe(true);
    await hub.setMotor(0, 50);
    await hub.setMotor(1, 50);
    const x0 = FIELD_ROBOTS.get(1).robot.x;
    await sleep(200);
    expect(FIELD_ROBOTS.get(1).robot.x).toBeGreaterThan(x0);
    await hub.stopAllMotors();
    expect(FIELD_ROBOTS.get(1).motors[0].run).toBe(0);
  });

  it('answers unknown messages with nothing and keeps working', async () => {
    hub = new Spike(new SpikeSimTransport());
    await hub.connect();
    await expect(hub.request(Uint8Array.of(MSG.UUID_REQ), { timeout: 100 })).rejects.toThrow();
    expect((await hub.getDeviceInfo()).name).toBe('SPIKE (sim)');
  });
});

describe('blocks → MicroPython', () => {
  const build = (json) => {
    setBlockPorts(BRICKS.spike);
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(json, ws);
    return ws;
  };
  const n = (v) => ({ shadow: { type: 'math_number', fields: { NUM: v } } });

  it('compiles a program for the SPIKE App 3 firmware', async () => {
    await applyBlocklyLocale('en');
    const ws = build({
      blocks: {
        blocks: [
          {
            type: 'nxt_start',
            inputs: {
              DO: {
                block: {
                  type: 'nxt_drive_for',
                  fields: { DIR: '1' },
                  inputs: { SPEED: n(60), SECS: n(2) },
                  next: {
                    block: {
                      type: 'nxt_forever',
                      inputs: {
                        DO: {
                          block: {
                            type: 'controls_if',
                            inputs: {
                              IF0: { block: { type: 'nxt_touch', fields: { PORT: '4' } } },
                              DO0: { block: { type: 'nxt_motor_rotate', fields: { PORT: '2' }, inputs: { DEG: n(90), POWER: n(50) } } },
                            },
                            next: { block: { type: 'nxt_print', inputs: { TEXT: { block: { type: 'nxt_distance', fields: { PORT: '2' } } } } } },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          { type: 'nxt_start', inputs: { DO: { block: { type: 'nxt_note', fields: { NOTE: 'A4' }, inputs: { MS: n(200) } } } } },
        ],
      },
    });
    const { code, starts } = compilePython(ws, { left: 4, right: 5 });
    expect(starts).toBe(2);
    expect(code).toContain('motor_pair.pair(motor_pair.PAIR_1, port.E, port.F)');
    expect(code).toContain('async def start_1():');
    expect(code).toContain('await _tank_for(1 * (60), 1 * (60), 2)');
    expect(code).toContain('if force_sensor.pressed(port.E):');
    expect(code).toContain('await _rotate(port.C, 90, 50)');
    expect(code).toContain('print(_distance(port.C))');
    expect(code).toContain('await sound.beep(440, int(200), 100)');
    expect(code).toMatch(/runloop\.run\(start_1\(\), start_2\(\)\)\n$/);
    // every block code line sits inside a coroutine: nothing awaits at module level
    expect(code.split('\n').filter((l) => l.startsWith('await'))).toEqual([]);
  });

  it('user functions become coroutines and are awaited', async () => {
    await applyBlocklyLocale('en');
    const ws = build({
      blocks: {
        blocks: [
          { type: 'procedures_defnoreturn', fields: { NAME: 'dance' }, inputs: { STACK: { block: { type: 'nxt_wait', inputs: { SECS: n(1) } } } } },
          { type: 'nxt_start', inputs: { DO: { block: { type: 'procedures_callnoreturn', extraState: { name: 'dance' } } } } },
        ],
      },
    });
    const { code } = compilePython(ws);
    expect(code).toContain('async def dance():');
    expect(code).toContain('await dance()');
    expect(code).toContain('await runloop.sleep_ms(int((1) * 1000))');
  });

  it('no start block: nothing to run', async () => {
    await applyBlocklyLocale('en');
    const { starts, code } = compilePython(build({ blocks: { blocks: [{ type: 'nxt_stop' }] } }));
    expect(starts).toBe(0);
    expect(code).not.toContain('runloop.run(');
  });
});

describe('SPIKE Essential', () => {
  it('speaks LWP3: live motors, the tilt sensor, SPIKE sensors read by kind', async () => {
    const { PoweredUpHub, EssentialSimTransport, Lwp3Sim, IO, SENSOR_MODES } = await import('../src/lib/lwp3.js');
    const ess = BRICKS.spikeEssential;
    expect(ess.motorPorts).toEqual(['A', 'B']);
    expect([...ess.features]).toEqual(expect.arrayContaining(['motors', 'tacho', 'imu', 'sensors']));
    expect([...ess.features]).not.toContain('hubPrograms');
    const hub = ess.create(new EssentialSimTransport());
    expect(hub).toBeInstanceOf(PoweredUpHub);
    await hub.connect();
    expect(hub.systemType).toBe(0x83);
    await hub.setMotor(0, 50);
    await hub.stopAllMotors();
    expect(hub.tilt).not.toBeUndefined();
    await hub.disconnect();
    // values of the SPIKE sensors: color numbers, cm from mm, no echo = 255, touch
    expect(SENSOR_MODES[IO.SPIKE_COLOR].colorFull[1]([9])).toBe(9);
    expect(SENSOR_MODES[IO.SPIKE_COLOR].colorFull[1]([255])).toBe(255);
    expect(SENSOR_MODES[IO.SPIKE_DISTANCE].ultrasonic[1]([0xf4, 0x01])).toBe(50);
    expect(SENSOR_MODES[IO.SPIKE_DISTANCE].ultrasonic[1]([0xff, 0xff])).toBe(255);
    expect(SENSOR_MODES[IO.SPIKE_FORCE].touch[1]([1])).toBe(1);
    expect(Lwp3Sim).toBeTypeOf('function');
  });
});
