import { describe, it, expect, beforeEach } from 'vitest';
import { PybricksHub, PybricksSimTransport, PybricksEssentialSimTransport, PybricksTechnicSimTransport, PybricksCitySimTransport, PybricksMoveSimTransport, parseCapabilities, HELPER, CAP_REPL, programBytes } from '../src/lib/pybricks.js';
import { PROGRAM_SOURCE } from '../src/lib/pybricksHub.js';
import { PROGRAM_HASH } from '../src/lib/pybricksProgram.js';
import { createHash } from 'node:crypto';
import { clearField } from '../src/lib/simulator.js';
import { BRICKS, brickHas } from '../src/lib/bricks/index.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('Pybricks protocol', () => {
  it('reads the hub capabilities (10 and 11 bytes)', () => {
    const b = new DataView(new ArrayBuffer(11));
    b.setUint16(0, 158, true);
    b.setUint32(2, CAP_REPL | 2, true);
    b.setUint32(6, 32768, true);
    b.setUint8(10, 5);
    expect(parseCapabilities(b)).toEqual({ maxWrite: 158, flags: 3, maxProgram: 32768, slots: 5 });
    expect(parseCapabilities(new DataView(b.buffer, 0, 10)).slots).toBe(0);
  });

  it('the helper is plain ASCII Python, every function the client calls is defined', () => {
    expect(/^[\x09\x0a\x20-\x7e]*$/.test(HELPER)).toBe(true);
    for (const f of ['R', 'I', 'K', 'M', 'G', 'S', 'Z', 'X', 'V', 'B', 'T']) expect(HELPER).toContain(`def ${f}(`);
  });
});

describe('Pybricks program for the hub', () => {
  it('is compiled from the current source (else: node scripts/build-pybricks.mjs)', () => {
    expect(createHash('sha256').update(PROGRAM_SOURCE).digest('hex').slice(0, 16)).toBe(PROGRAM_HASH);
  });

  it('is in the multi-mpy6 format: size, "__main__", an mpy v6 file', () => {
    const b = programBytes();
    const size = new DataView(b.buffer, b.byteOffset).getUint32(0, true);
    expect(new TextDecoder().decode(b.slice(4, 13))).toBe('__main__\0');
    expect(b.length).toBe(4 + 9 + size);
    expect([b[13], b[14]]).toEqual([0x4d, 6]); // 'M', version 6
  });
});

describe('Pybricks hub client with its program on the simulated hub', () => {
  let hub;
  beforeEach(async () => {
    clearField();
    hub = new PybricksHub(new PybricksSimTransport());
  });

  it('downloads the program with progress, starts it in the selected slot', async () => {
    const steps = [];
    hub.onprogress = (p) => steps.push(p);
    hub.slot = 2;
    const sent = [];
    const command = hub.t.command.bind(hub.t);
    hub.t.command = (b) => (sent.push(Array.from(b)), command(b));
    await hub.connect();
    expect(hub.mode).toBe('program');
    expect(hub.hubName).toBe('PrimeHub');
    expect(steps.at(-1)).toEqual({ step: 'start' });
    expect(steps.filter((s) => s.step === 'upload').at(-1).done).toBe(programBytes().length);
    expect(sent.find((b) => b[0] === 1)).toEqual([1, 2]); // START, slot 2
    expect(hub.t.sim.programSize).toBe(programBytes().length);
    expect(await hub.read(3, 'c')).toBe(6);
    await hub.disconnect();
  });

  it('the hub stops the motors when the app goes quiet', async () => {
    await hub.connect();
    clearInterval(hub.keepAlive); // the app hangs
    await hub.setMotor(0, 60);
    await sleep(100);
    expect(hub.t.sim.world.motors[0].power).toBe(60);
    await sleep(1300);
    expect(hub.t.sim.world.motors[0].power).toBe(0);
    await hub.t.close();
  });

  it('keeps the motors going while the app is there', async () => {
    await hub.connect();
    await hub.setMotor(0, 60);
    await sleep(1400);
    expect(hub.t.sim.world.motors[0].power).toBe(60);
    await hub.disconnect();
  });
});

describe('Pybricks hub client on the simulated REPL (hubs without programs)', () => {
  let hub;
  beforeEach(async () => {
    clearField();
    hub = new PybricksHub(new PybricksSimTransport());
    hub.t.caps = { maxWrite: 158, flags: CAP_REPL, maxProgram: 0, slots: 0 };
    await hub.connect();
  });

  it('starts the REPL, pastes the helper, learns the hub', async () => {
    expect(hub.mode).toBe('repl');
    expect(hub.hubName).toBe('PrimeHub');
    expect(hub.speaker).toBe(true);
    expect(hub.t.sim.helper).toBe(true);
    expect(await hub.getBatteryPct()).toBe(83);
    expect(await hub.detectSensor(3)).toContain('colorFull');
    expect(await hub.detectSensor(2)).toEqual(['ultrasonic']);
    expect(await hub.read(3, 'c')).toBe(6); // white floor
    expect(await hub.read(0, 'c')).toBeNull(); // a motor
    await hub.disconnect();
  });

  it('turns a motor by degrees, then reports it idle', async () => {
    await hub.setMotor(0, 50, 270);
    let s = await hub.getOutputState(0);
    for (let i = 0; i < 160 && s.runState; i++) {
      await sleep(25);
      s = await hub.getOutputState(0);
    }
    expect(s.runState).toBe(0);
    expect(Math.abs(s.rotationCount - 270)).toBeLessThan(6);
    await hub.resetMotorPosition(0);
    expect((await hub.getOutputState(0)).rotationCount).toBe(0);
    await hub.disconnect();
  });

  it('long commands are split to fit one write', async () => {
    hub.t.caps.maxWrite = 20;
    expect(await hub.call('I')).toMatch(/^PrimeHub 6/);
    await hub.disconnect();
  });
});

describe('Pybricks models', () => {
  it('Technic, City and Move hubs: the same program, their own ports', async () => {
    for (const [T, name, ports] of [[PybricksTechnicSimTransport, 'TechnicHub', 4], [PybricksCitySimTransport, 'CityHub', 2], [PybricksMoveSimTransport, 'MoveHub', 4]]) {
      clearField();
      const hub = new PybricksHub(new T(), { hubs: [name] });
      await hub.connect();
      expect(hub.hubName).toBe(name);
      expect(hub.portCount).toBe(ports);
      expect(hub.speaker).toBe(false);
      await hub.disconnect();
    }
  });

  it('shows a picture on the light matrix', async () => {
    clearField();
    const hub = new PybricksHub(new PybricksSimTransport());
    await hub.connect();
    await hub.showMatrix(0x1f);
    await sleep(30);
    expect(hub.t.sim.world.matrix).toBe(0x1f);
    await hub.disconnect();
  });

  it('refuses an Essential hub as Prime', async () => {
    clearField();
    await expect(new PybricksHub(new PybricksEssentialSimTransport()).connect()).rejects.toThrow();
  });

  it('live control: motors and turns by degrees, no programs on the hub', () => {
    expect(brickHas(BRICKS.pybricksPrime, ['motors', 'tacho', 'tone', 'sensors'])).toBe(true);
    expect(brickHas(BRICKS.pybricksEssential, 'hubPrograms')).toBe(false);
  });
});
