import { describe, it, expect, afterEach } from 'vitest';
import { MicrobitCar, MicrobitCarSimTransport, MicrobitCarBleTransport, UART_TO_MICROBIT } from '../src/lib/microbitcar.js';
import { clearField } from '../src/lib/simulator.js';
import { BRICKS, brickHas } from '../src/lib/bricks/index.js';
import { ROBOTS } from '../src/lib/robots.js';
import { readFileSync, existsSync } from 'node:fs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('micro:bit car', () => {
  afterEach(() => clearField());

  it('the model and its chassis', () => {
    expect(brickHas(BRICKS.microbitCar, ['motors', 'turn', 'sensors', 'sensor:ultrasonic', 'microbitHex'])).toBe(true);
    expect(Object.values(ROBOTS).filter((r) => r.brick === 'microbitCar').length).toBe(4);
    expect(new MicrobitCarBleTransport().requestOptions().filters[0].namePrefix).toBe('BBC micro:bit');
    expect(UART_TO_MICROBIT.startsWith('6e400003')).toBe(true);
  });

  it('the program is built, with the same protocol', () => {
    const hex = 'public/microbit/zibrick-car.hex';
    expect(existsSync(hex)).toBe(true);
    const src = readFileSync('microbit/main.ts', 'utf8');
    for (const cmd of ['"M"', '"S"', '"C"', '"D"', '"N"', '"V"', '"L"', '"T"']) expect(src).toContain(`c == ${cmd}`);
  });

  it('on the simulator: connects, chassis, drives again before the program’s 1 s stop, sensors', async () => {
    const tr = new MicrobitCarSimTransport();
    const car = new MicrobitCar(tr);
    await car.connect();
    await ROBOTS.maqueen.setup(car);
    expect(tr.lines).toContain('C 2');
    await car.setMotor(0, 50);
    await car.setMotor(1, -50);
    expect(tr.world.motors[0].power).toBe(50);
    expect(tr.world.motors[1].power).toBe(-50);
    const n = tr.lines.filter((l) => l.startsWith('M')).length;
    await sleep(450);
    expect(tr.lines.filter((l) => l.startsWith('M')).length).toBeGreaterThan(n);
    await car.stopAllMotors();
    expect(tr.world.motors[0].power).toBe(0);
    expect(await car.readDistance()).toBeGreaterThan(0);
    expect(await car.readLine()).toHaveLength(2);
    const ultra = await BRICKS.microbitCar.sensorDrivers.ultrasonic.read(car, 0);
    expect(ultra.value).toBeGreaterThan(0);
    await car.disconnect();
  });

  it('a micro:bit without the program: a clear error', async () => {
    const tr = new MicrobitCarSimTransport();
    tr.send = async () => {}; // says nothing back
    await expect(new MicrobitCar(tr).connect()).rejects.toThrow();
  });
});
