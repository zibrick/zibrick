import { describe, it, expect, beforeEach } from 'vitest';
import { message, parseMessages, REQ, MSG, PoweredUpHub, BoostSimTransport, CitySimTransport, IO, cdDistanceCm } from '../src/lib/lwp3.js';
import { SimTransport } from '../src/lib/simulator.js';
import { BRICKS, brickHas } from '../src/lib/bricks/index.js';

const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('LWP3 messages (as in LEGO’s documentation)', () => {
  it('builds the common header and commands', () => {
    expect(hex(message(MSG.HUB_PROPERTY, [0x06, 0x02]))).toBe('05 00 01 06 02'); // battery: enable updates
    expect(hex(REQ.power(0, 50))).toBe('08 00 81 00 11 51 00 32'); // WriteDirectModeData mode 0
    expect(hex(REQ.power(1, -100))).toBe('08 00 81 01 11 51 00 9c');
    expect(hex(REQ.speedForDegrees(2, 360, -40))).toBe('0e 00 81 02 11 0b 68 01 00 00 d8 64 7f 00'); // brake = 127
    expect(hex(REQ.subscribe(3, 2))).toBe('0a 00 41 03 02 01 00 00 00 01');
    expect(hex(REQ.presetEncoder(0))).toBe('0b 00 81 00 11 51 02 00 00 00 00');
    expect(hex(REQ.setName('Bot'))).toBe('08 00 01 01 01 42 6f 74');
  });

  it('splits notifications that hold several messages', () => {
    const two = Uint8Array.from([...message(0x45, [0, 5]), ...message(0x82, [0, 0x0a])]);
    expect(parseMessages(two).map((m) => [m.type, hex(m.payload)])).toEqual([[0x45, '00 05'], [0x82, '00 0a']]);
  });

  it('distance of the Color & Distance sensor in cm', () => {
    expect(cdDistanceCm(0)).toBe(0);
    expect(cdDistanceCm(4)).toBe(8.1);
    expect(cdDistanceCm(10)).toBe(255);
  });
});

describe('Powered Up hub client on the simulated Move Hub', () => {
  let hub;
  beforeEach(async () => {
    SimTransport.brick = null;
    hub = new PoweredUpHub(new BoostSimTransport(), { kind: 'boost', motorPortIds: [0, 1, 2, 3], sensorPortIds: [2, 3] });
    await hub.connect();
  });

  it('learns what is plugged in, the battery and the name', async () => {
    expect(hub.devices.get(0).io).toBe(IO.MOVE_HUB_MOTOR);
    expect(hub.devices.get(2).io).toBe(IO.COLOR_DISTANCE);
    expect(await hub.getBatteryPct()).toBe(87);
    expect((await hub.getDeviceInfo()).name).toBe('Move Hub (sim)');
    expect(await hub.detectSensor(0)).toContain('colorFull'); // sensor port 0 = C
    await hub.setBrickName('Vernie');
    expect(hub.name).toBe('Vernie');
    await hub.disconnect();
  });

  it('turns a motor by degrees and reports when it is done', async () => {
    await hub.setMotor(3, 60, 180);
    expect((await hub.getOutputState(3)).runState).toBeTruthy();
    for (let i = 0; i < 160 && (await hub.getOutputState(3)).runState; i++) await sleep(25); // up to 4 s: the full suite runs in parallel
    const s = await hub.getOutputState(3);
    expect(s.runState).toBe(0);
    expect(Math.abs(s.rotationCount - 180)).toBeLessThan(5);
    await hub.resetMotorPosition(3);
    expect((await hub.getOutputState(3)).rotationCount).toBe(0);
    await hub.disconnect();
  });

  it('reads the color sensor (white floor, no line under it at the start)', async () => {
    expect(await hub.readSensor(0, 'colorFull')).toBe(10);
    expect(await hub.readSensor(0, 'touch')).toBeNull(); // the Color & Distance sensor has no touch
    expect(await hub.readSensor(1, 'colorFull')).toBeNull(); // nothing on D but a motor
    await hub.disconnect();
  });

  it('refuses a hub of another kind', async () => {
    const city = new PoweredUpHub(new CitySimTransport(), { kind: 'boost' });
    await expect(city.connect()).rejects.toThrow();
  });
});

describe('Powered Up models', () => {
  it('City Hub: no rotation sensors, so turns go by time', () => {
    expect(brickHas(BRICKS.cityhub, 'tacho')).toBe(false);
    expect(brickHas(BRICKS.boost, ['motors', 'tacho', 'tone'])).toBe(true);
  });
});
