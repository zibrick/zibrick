// @vitest-environment jsdom
// DUPLO train: the colored action bricks on the track (stop, reverse, horn, refill, lights).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { SimTransport } from '../src/lib/simulator.js';
import { useConnectionStore } from '../src/stores/connection.js';
import { useDriveStore } from '../src/stores/drive.js';
import { useProgramStore } from '../src/stores/program.js';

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
});
