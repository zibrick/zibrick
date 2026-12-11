import { describe, it, expect } from 'vitest';
import { tracksToDirection, evoMessage, evoMove, cyberText, EvolutionRobot, EvoSimTransport, CyberRobot, CyberSimTransport, EVO_PAUSE } from '../src/lib/clementoni.js';
import { clearField } from '../src/lib/simulator.js';

describe('Clementoni robots driven by direction', () => {
  it('wheel powers → direction', () => {
    expect(tracksToDirection(0, 0).dir).toBe(null);
    expect(tracksToDirection(80, 70)).toEqual({ dir: 'F', power: 75 });
    expect(tracksToDirection(-50, -50).dir).toBe('B');
    expect(tracksToDirection(-60, 60).dir).toBe('L');
    expect(tracksToDirection(100, 20).dir).toBe('R');
  });

  it('Evolution messages as the apps send them', () => {
    expect([...evoMessage()]).toEqual(EVO_PAUSE);
    expect([...evoMessage({ dir: 'F', power: 30 })]).toEqual([0x58, 0x02, 0x40, 0x40, 0, 0]);
    expect(evoMessage({ dir: 'R', power: 100 })[1]).toBe(0x10);
    expect(evoMessage({ sound: 0 })[4]).toBe(0x15);
    expect(evoMessage({ eyes: 0 })[5]).toBe(0x3b);
    expect(evoMessage({ eyes: 1, firmware: 1 })[5]).toBe(0x36);
    expect(evoMove(0x0a)).toEqual({ dir: 'L', power: 50 });
  });

  it('Cyber Robot text commands', () => {
    expect(cyberText.move('F')).toBe('12D0S-1');
    expect(cyberText.move('R')).toBe('12D3S-1');
    expect(cyberText.sound(3)).toBe('563E');
    expect(cyberText.light(9)).toBe('784');
  });

  for (const [name, Client, Sim] of [['Evolution', EvolutionRobot, EvoSimTransport], ['Cyber', CyberRobot, CyberSimTransport]]) {
    it(`${name}: the simulated robot drives where the wheels say and stops`, async () => {
      clearField();
      const tr = new Sim();
      const c = new Client(tr);
      await c.connect();
      c.setMotor(0, -70);
      await c.setMotor(1, 70);
      expect(tr.brick.motors.slice(0, 2).map((m) => Math.sign(m.power))).toEqual([-1, 1]);
      await c.playSound(2);
      expect(tr.brick.tones.at(-1).sound).toBe(2);
      await c.disconnect();
      expect(tr.brick.motors[0].power).toBe(0);
      clearField();
    });
  }
});
