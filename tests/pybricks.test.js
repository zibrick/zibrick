import { describe, it, expect, beforeEach } from 'vitest';
import { PybricksHub, PybricksSimTransport, PybricksEssentialSimTransport, parseCapabilities, HELPER, CAP_REPL } from '../src/lib/pybricks.js';
import { SimTransport } from '../src/lib/simulator.js';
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

describe('Pybricks hub client on the simulated REPL', () => {
  let hub;
  beforeEach(async () => {
    SimTransport.brick = null;
    hub = new PybricksHub(new PybricksSimTransport());
    await hub.connect();
  });

  it('starts the REPL, pastes the helper, learns the hub', async () => {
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
  it('refuses an Essential hub as Prime', async () => {
    SimTransport.brick = null;
    await expect(new PybricksHub(new PybricksEssentialSimTransport()).connect()).rejects.toThrow();
  });

  it('live control: motors and turns by degrees, no programs on the hub', () => {
    expect(brickHas(BRICKS.pybricksPrime, ['motors', 'tacho', 'tone', 'sensors'])).toBe(true);
    expect(brickHas(BRICKS.pybricksEssential, 'hubPrograms')).toBe(false);
  });
});
