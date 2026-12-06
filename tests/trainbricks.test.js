// @vitest-environment jsdom
// DUPLO train: the colored action bricks on the track (stop, reverse, horn, refill, lights).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { SimTransport } from '../src/lib/simulator.js';
import { useConnectionStore } from '../src/stores/connection.js';
import { useDriveStore } from '../src/stores/drive.js';
import { useProgramStore } from '../src/stores/program.js';
import { useSensorsStore } from '../src/stores/sensors.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('DUPLO action bricks', () => {
  let conn, drive;
  beforeEach(async () => {
    localStorage.clear();
    setActivePinia(createPinia());
    conn = useConnectionStore();
    drive = useDriveStore();
    useProgramStore();
    await conn.setModel('duplotrain');
    drive.settings.robot = 'duplotrain';
    await conn.connect('sim');
  });
  afterEach(async () => {
    await conn.disconnect();
    SimTransport.brick?.stop?.();
    SimTransport.brick = null;
  });

  // put a brick under the engine (the simulated floor would report "no color" again at once)
  let under = 255;
  const brick = (color) => {
    under = color;
    Object.defineProperty(conn.nxt, 'trackColor', { get: () => under, configurable: true });
  };

  it('red stops, yellow blows the horn, only while driving', async () => {
    const sounds = [];
    const play = conn.nxt.playSound.bind(conn.nxt);
    conn.nxt.playSound = (n) => (sounds.push(n), play(n));
    brick(7); // standing on a yellow brick: nothing
    await sleep(150);
    expect(sounds).toEqual([]);
    drive.setInput('joystick', 0, 1);
    await sleep(200);
    expect(drive.out.left).toBeGreaterThan(0);
    brick(255);
    await sleep(100);
    brick(7);
    await sleep(100);
    expect(sounds).toEqual([4]);
    brick(9);
    await sleep(150);
    expect(drive.out.left).toBe(0);
    expect(sounds).toEqual([4, 1]);
  });

  it('green reverses until the stick is let go', async () => {
    drive.setInput('joystick', 0, 1);
    await sleep(200);
    brick(6);
    await sleep(150);
    expect(drive.out.left).toBeLessThan(0);
    drive.setInput('joystick', 0, 0);
    await sleep(100);
    drive.setInput('joystick', 0, 1);
    await sleep(150);
    expect(drive.out.left).toBeGreaterThan(0);
  });

  it('a flickering green brick reverses once', async () => {
    drive.setInput('joystick', 0, 1);
    await sleep(200);
    for (const c of [6, 255, 6, 5, 6]) {
      brick(c);
      await sleep(70);
    }
    await sleep(100);
    expect(drive.out.left).toBeLessThan(0);
  });

  it('can be switched off', async () => {
    drive.settings.trainBricks = false;
    drive.setInput('joystick', 0, 1);
    await sleep(200);
    brick(9);
    await sleep(150);
    expect(drive.out.left).toBeGreaterThan(0);
  });

  it('any color can be given any action: orange = station, purple = slow, azure = full speed', async () => {
    drive.setTrackAction(8, 'pause');
    drive.setTrackAction(2, 'slow');
    drive.setTrackAction(4, 'fast');
    drive.setInput('joystick', 0, 1);
    await sleep(200);
    const full = drive.out.left;
    brick(2);
    await sleep(150);
    expect(drive.out.left).toBeLessThan(full * 0.8); // slower, still going
    expect(drive.out.left).toBeGreaterThan(0);
    brick(4);
    await sleep(150);
    expect(drive.out.left).toBe(full);
    brick(8);
    await sleep(150);
    expect(drive.out.left).toBe(0); // standing at the station...
    await sleep(3100);
    expect(drive.out.left).toBe(full); // ...and on again, the stick is still held
    drive.resetTrackActions();
    expect(drive.trackActions[8]).toBeUndefined();
    expect(drive.trackActions[9]).toBe('stop');
  }, 10000);
});

describe('floor colors for any robot with a color sensor', () => {
  let conn, drive, sensors;
  beforeEach(async () => {
    localStorage.clear();
    setActivePinia(createPinia());
    conn = useConnectionStore();
    drive = useDriveStore();
    useProgramStore();
    sensors = useSensorsStore();
    await conn.setModel('nxt');
    sensors.settings.ports[2] = 'colorFull';
    await conn.connect('sim');
  });
  afterEach(async () => {
    await conn.disconnect();
    SimTransport.brick?.stop?.();
    SimTransport.brick = null;
  });

  it('an NXT robot stops on red and slows down on blue, only when the user chose it', async () => {
    expect(drive.floorKind).toBe('nxt');
    expect(drive.trackActions).toEqual({}); // a robot does nothing out of the box
    let seen = 4; // yellow
    const read = sensors.read;
    sensors.read = async (p) => (p === 2 ? { value: seen } : read(p));
    drive.setTrackAction(9, 'stop');
    drive.setTrackAction(3, 'slow');
    drive.setInput('joystick', 0, 1);
    await sleep(300);
    const full = drive.out.left;
    expect(full).toBeGreaterThan(0);
    seen = 2; // blue
    await sleep(300);
    expect(drive.out.left).toBeLessThan(full * 0.8);
    expect(drive.out.left).toBeGreaterThan(0);
    seen = 5; // red
    await sleep(300);
    expect(drive.out.left).toBe(0);
  }, 10000);
});
