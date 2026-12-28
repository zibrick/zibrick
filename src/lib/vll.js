// LEGO Micro Scout (and the Code Pilot) over VLL, the Visible Light Link: the brick reads codes
// from flashes of light on its light sensor. The phone's screen flashes them, or the LEGO USB tower in VLL mode.
//
// Facts (no code taken): NQC vll.nqh, JorgePe/mindstorms-vll, Adrian Sieber's notes, Doug Eaton's
// notes. Light on ≥ 400 ms, start: off 20 ms; bit 0: on 40, off 20; bit 1: on 20, off 40; stop: on
// 20, off 60, on 120, then the light stays on. A code is 10 bits, MSB first: a 3-bit checksum,
// then 7 data bits. Whether a phone screen is fast enough (20 ms ≈ one frame at 50–60 Hz) is not
// known: not tried on a Micro Scout.
import { t } from '../i18n/index.js';
import { fieldBrick } from './simulator.js';
import { RcxUsbTowerTransport } from './rcx.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Micro Scout codes: direct mode and script mode (script steps are kept by the brick, up to 15)
export const VLL = {
  FORWARD: 0, REVERSE: 1, STOP: 10, BEEP: 4, // beeps 1–5: 4–8
  RUN: 33, DELETE: 34,
  SCRIPT_FORWARD: 16, SCRIPT_REVERSE: 20, // 0.5 / 1 / 2 / 5 s: +0…3
  SCRIPT_BEEP: 24, // 1–5: 24–28
  WAIT_LIGHT: 29, SEEK_LIGHT: 30, CODE: 31, KEEP_ALIVE: 32,
};

/** The 10-bit word of a code 0..127: checksum, then the code. */
export function vllWord(n) {
  n &= 0x7f;
  const chk = 7 - ((n + (n >> 2) + (n >> 4)) & 7);
  return ((chk & 7) << 7) | n;
}

/** The flashes of one code: [[on, ms], …] (the light was on for the lead-in before them). */
export function vllPulses(n) {
  const out = [[false, 20]];
  const w = vllWord(n);
  for (let bit = 9; bit >= 0; bit--) out.push(...((w >> bit) & 1 ? [[true, 20], [false, 40]] : [[true, 40], [false, 20]]));
  out.push([true, 20], [false, 60], [true, 120]);
  return out;
}

export const LEAD_IN_MS = 400;

/**
 * The screen as the light: a white square at the top of the page for the Micro Scout's sensor.
 * send(code) queues a code; codes go one after another (about 1.2 s each).
 */
export class VllScreenTransport {
  constructor() {
    this.ondisconnect = null;
    this.el = null;
    this._queue = Promise.resolve();
  }

  static isSupported() {
    return typeof document !== 'undefined';
  }

  get label() {
    return t('connect.vllScreen');
  }

  get name() {
    return 'Micro Scout';
  }

  async open() {
    const el = document.createElement('div');
    el.className = 'vll-light';
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', t('vll.light'));
    const tip = document.createElement('div');
    tip.className = 'vll-tip';
    tip.textContent = t('vll.hold');
    el.append(tip);
    Object.assign(el.style, {
      position: 'fixed', top: '64px', left: '50%', transform: 'translateX(-50%)', width: '140px', height: '140px',
      background: '#fff', zIndex: 6500, display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
      border: '2px solid #888', boxSizing: 'border-box',
    });
    Object.assign(tip.style, { color: '#000', font: '12px sans-serif', padding: '4px', textAlign: 'center', background: '#fff' });
    document.body.append(el);
    this.el = el;
    this.tip = tip;
  }

  _light(on) {
    if (!this.el) return;
    this.el.style.background = on ? '#fff' : '#000';
    this.tip.style.visibility = on ? 'visible' : 'hidden';
  }

  /** Wait until `ms` after `t0` on the clock, so the steps don't drift. */
  async _until(at) {
    const wait = at - performance.now();
    if (wait > 4) await sleep(wait - 2);
    while (performance.now() < at);
  }

  send(code) {
    const run = async () => {
      if (!this.el) return;
      this._light(true);
      let at = performance.now() + LEAD_IN_MS;
      await this._until(at);
      for (const [on, ms] of vllPulses(code)) {
        this._light(on);
        at += ms;
        await this._until(at);
      }
      this._light(true);
    };
    const p = this._queue.then(run);
    this._queue = p.catch(() => {});
    return p;
  }

  async close() {
    await this._queue;
    this.el?.remove();
    this.el = null;
  }
}

/**
 * The bytes the LEGO USB tower plays in its VLL mode for one code: the tower does the timing itself.
 * Each byte is (ticks << 1) | light: 0x51 light 40 ticks (the lead-in), 0x0A dark 5 (start); a 1 bit
 * is 0x0B 0x14 (light 5, dark 10), a 0 bit 0x15 0x0A (light 10, dark 5); 0x0B 0x0B 0x00 ends it.
 * 3 checksum bits and 7 data bits, MSB first, as on the screen. Facts from hangrydave/InfraredBrickTower
 * (traffic of the LEGO SDK 2.5) and BlissCA/lego-blockly (measured: a tick ≈ 1 ms on a real tower).
 */
export function vllTowerPacket(code) {
  const w = vllWord(code);
  const out = [0x51, 0x0a];
  for (let bit = 9; bit >= 0; bit--) out.push(...((w >> bit) & 1 ? [0x0b, 0x14] : [0x15, 0x0a]));
  out.push(0x0b, 0x0b, 0x00);
  return Uint8Array.from(out);
}

/** The LEGO USB tower (RCX) switched to VLL: its red lamp flashes the codes. Hold the Micro Scout's sensor to it. */
export class VllUsbTowerTransport extends RcxUsbTowerTransport {
  constructor() {
    super();
    this._queue = Promise.resolve();
  }

  get name() {
    return 'Micro Scout';
  }

  async open() {
    await super.open();
    // the tower keeps its mode until it is reset: VLL now, infrared again on close
    await this._req(RcxUsbTowerTransport.REQ.SET_PARM, RcxUsbTowerTransport.PARM.MODE, 0x01, 6);
  }

  send(code) {
    const run = async () => {
      await super.send(vllTowerPacket(code));
      // the tower takes 16 bytes ahead: wait until the code (~0.2 s) is played
      await this._txIdle(1500);
    };
    const p = this._queue.then(run);
    this._queue = p.catch(() => {});
    return p;
  }

  async close() {
    await this._queue;
    if (this.device?.opened) await this._req(RcxUsbTowerTransport.REQ.SET_PARM, RcxUsbTowerTransport.PARM.MODE, 0x02, 6).catch(() => {});
    await super.close();
  }
}

/** A simulated Micro Scout on the field: its one motor drives the robot straight. */
export class VllSimTransport {
  constructor({ robot = 1 } = {}) {
    this.robot = robot;
    this.ondisconnect = null;
    this.codes = [];
  }

  static isSupported() {
    return true;
  }

  get label() {
    return t('connect.sim');
  }

  get name() {
    return 'Micro Scout (sim)';
  }

  async open() {
    this.world = fieldBrick(this.robot, 1);
    this.world.drive = { ...this.world.drive, left: 0, right: 0, dirLeft: 1, dirRight: 1, synced: null };
    this.world.start();
  }

  async send(code) {
    await sleep(5);
    this.codes.push(code);
    const m = this.world.motors[0];
    if (code === VLL.FORWARD || code === VLL.REVERSE) Object.assign(m, { power: code === VLL.FORWARD ? 70 : -70, run: 0x20, limit: 0, tacho: 0 });
    else if (code === VLL.STOP) Object.assign(m, { power: 0, run: 0, limit: 0 });
    else if (code >= VLL.BEEP && code < VLL.BEEP + 5) this.world.tones.push({ hz: 880, ms: 150 * (code - VLL.BEEP + 1) });
  }

  async close() {
    for (const m of this.world?.motors ?? []) Object.assign(m, { power: 0, run: 0, limit: 0 });
    this.world?.stop();
  }
}

/** The Micro Scout (client contract: lib/bricks/registry.js): one motor, forward / back / stop, beeps. */
export class MicroScout {
  constructor(transport) {
    this.t = transport;
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.soundCount = 5;
    this.dir = 0;
  }

  async connect() {
    await this.t.open();
    this.t.ondisconnect = () => this.ondisconnect?.();
  }

  async disconnect() {
    await this.stopAllMotors().catch(() => {});
    await this.t.close();
  }

  async getDeviceInfo() {
    return { name: 'Micro Scout' };
  }

  /** Power has only its sign: the Micro Scout runs at its own speed. Only changes are sent. */
  async setMotor(port, power) {
    const dir = Math.abs(power) < 10 ? 0 : Math.sign(power);
    if (dir === this.dir) return;
    this.dir = dir;
    await this.t.send(dir > 0 ? VLL.FORWARD : dir < 0 ? VLL.REVERSE : VLL.STOP);
  }

  async stopAllMotors() {
    this.dir = 0;
    await this.t.send(VLL.STOP);
  }

  playSound(n) {
    return this.t.send(VLL.BEEP + Math.max(0, Math.min(4, Math.round(n) - 1)));
  }
}
