import { describe, it, expect, afterEach } from 'vitest';
import { pfPwm, pfComboPwm, pfPulses, pfBytes, pfDecode, PowerFunctionsIr, PfSimTransport, PF } from '../src/lib/pfir.js';
import { BRICKS, CONTRACT } from '../src/lib/bricks/index.js';
import { clearField } from '../src/lib/simulator.js';

describe('Power Functions over the RCX serial tower', () => {
  afterEach(() => clearField());

  it('PWM steps and the Combo PWM message with its check nibble', () => {
    expect([0, 10, 50, 100, -14, -100].map(pfPwm)).toEqual([0, 1, 4, 7, 15, 9]);
    // channel 1, red forward 7, blue backward 7: 0100 1001 0111 + LRC
    const w = pfComboPwm(0, 7, 9);
    expect(w >> 4).toBe(0x497);
    expect(w & 0xf).toBe(0xf ^ 0x4 ^ 0x9 ^ 0x7);
  });

  it('pulse times fit the PF receiver: bits, start and stop', () => {
    const p = pfPulses([pfComboPwm(1, 3, 0)], { copies: 1, wake: false });
    expect(p.length).toBe(2 * 18 + 1);
    const bytes = pfBytes(p);
    // 115200 baud: 10 bits a byte; the whole message is a little over 10 ms + the pause after it
    const ms = (bytes.length * 10 * PF.BIT_US) / 1000;
    expect(ms).toBeGreaterThan(40);
    expect(ms).toBeLessThan(60);
  });

  it('the bytes on the line decode back to the same messages', () => {
    const words = [pfComboPwm(0, 7, 9), pfComboPwm(3, 0, 8)];
    expect(pfDecode(pfBytes(pfPulses(words)))).toEqual([...words, ...words]);
  });

  it('drives the simulated receivers: channel 1 red and blue are the left and right motors', async () => {
    const tr = new PfSimTransport();
    const pf = new PowerFunctionsIr(tr);
    await pf.connect();
    await pf.setMotor(0, 100);
    await pf.setMotor(1, -50);
    await pf._loop;
    expect(tr.world.motors[0].power).toBe(100);
    expect(tr.world.motors[1].power).toBe(-57); // step 4 of 7
    await pf.stopAllMotors();
    expect(tr.words.at(-1) & 0xff0).toBe(0x880); // brake both
    expect(tr.world.motors[0].power).toBe(0);
    await pf.disconnect();
  });

  it('is a model with its contract', () => {
    const b = BRICKS.pfIr;
    expect(b.motorPorts.length).toBe(8);
    for (const f of b.features) for (const m of CONTRACT[f] ?? []) expect(typeof PowerFunctionsIr.prototype[m], `${f}: ${m}`).toBe('function');
  });
});

describe('VLL through the USB tower', async () => {
  const { vllTowerPacket, vllWord } = await import('../src/lib/vll.js');
  it('plays the same 10 bits as the screen, 25 bytes a code', () => {
    const p = vllTowerPacket(4); // beep 1
    expect(p.length).toBe(25);
    expect([...p.slice(0, 2)]).toEqual([0x51, 0x0a]);
    expect([...p.slice(-3)]).toEqual([0x0b, 0x0b, 0x00]);
    const bits = [];
    for (let i = 2; i < 22; i += 2) bits.push(p[i] === 0x0b ? 1 : 0);
    expect(parseInt(bits.join(''), 2)).toBe(vllWord(4));
  });
});

describe('RCX remote through the tower', async () => {
  const { RcxRemote, remoteKeys, REMOTE_KEYS } = await import('../src/lib/rcxremote.js');
  const { rcxFrame } = await import('../src/lib/rcx.js');
  it('reads the key mask, low byte first, and lets go when the packets stop', async () => {
    expect(remoteKeys(REMOTE_KEYS.aFwd | REMOTE_KEYS.cRev)).toMatchObject({ a: 1, b: 0, c: -1, stop: false });
    expect(remoteKeys(REMOTE_KEYS.p3 | REMOTE_KEYS.msg2)).toMatchObject({ program: 3, msg: 2 });
    const tr = { open: async () => {}, close: async () => {} };
    const r = new RcxRemote(tr);
    const seen = [];
    r.onchange = (k) => seen.push(k);
    await r.connect();
    const w = REMOTE_KEYS.aFwd | REMOTE_KEYS.cFwd;
    tr.onbytes(rcxFrame([0xda, w & 0xff, w >> 8])); // with the toggle bit
    tr.onbytes(rcxFrame([0xd2, w & 0xff, w >> 8])); // held: no new change
    expect(seen).toEqual([remoteKeys(w)]);
    await new Promise((ok) => setTimeout(ok, 450));
    expect(seen.at(-1)).toMatchObject({ a: 0, c: 0 });
    await r.disconnect();
  });
});
