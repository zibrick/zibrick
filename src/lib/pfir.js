// LEGO Power Functions infrared (the IR receiver 8884 and the trains' receivers) sent through the
// RCX serial infrared tower 9713. The tower puts out 38 kHz light while its serial line is at 0, so
// at 115200 baud the app draws the PF pulses with the bits of the bytes it writes.
//
// Facts (no code taken): the LEGO Power Functions RC protocol v1.20 (frame, Combo PWM mode,
// timings: a mark of 6 periods ≈ 158 µs, pauses 263 / 553 / 1026 µs for 0 / 1 / start-stop),
// BlissCA/lego-blockly (the tower at 115200 baud with DTR and RTS on, a short wake-up burst first).
// Not tried on a tower: no tower here.
import { RawSerialTransport } from './transport.js';
import { t } from '../i18n/index.js';
import { fieldBrick } from './simulator.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export const PF = {
  BAUD: 115200,
  BIT_US: 1e6 / 115200, // one serial bit ≈ 8.68 µs
  MARK_US: 158,
  PAUSE_US: [263, 553], // after a 0 bit, after a 1 bit
  START_STOP_US: 1026,
  WAKE: [250, 2500], // a short burst wakes the tower's transmitter, then quiet
  COPIES: 2, // each command goes out twice: one lost copy changes nothing
  KEEP_MS: 300, // the receiver stops a motor ~1.2 s after the last command: repeat while it turns
  BRAKE: 0x8,
};

/** −100..100 % → the 4-bit PWM value: 0 float, 1–7 forward, 9–15 backward (15 = slowest). */
export function pfPwm(power) {
  const p = clamp(Math.round(Number(power) || 0), -100, 100);
  if (!p) return 0;
  const step = clamp(Math.ceil((Math.abs(p) * 7) / 100), 1, 7);
  return p > 0 ? step : 16 - step;
}

/** The 16-bit Combo PWM message: both outputs (red A, blue B) of one channel 0..3. */
export function pfComboPwm(channel, red, blue) {
  const n1 = 0b0100 | (channel & 3); // toggle 0, escape 1 (= Combo PWM), channel
  const n2 = blue & 0xf;
  const n3 = red & 0xf;
  const lrc = 0xf ^ n1 ^ n2 ^ n3;
  return (n1 << 12) | (n2 << 8) | (n3 << 4) | lrc;
}

/** [light on?, µs] pieces of the light for a list of messages, `copies` times each, with the pauses PF asks for. */
export function pfPulses(words, { copies = PF.COPIES, wake = true } = {}) {
  const out = [];
  if (wake) out.push([true, PF.WAKE[0]], [false, PF.WAKE[1]]);
  const frame = (w) => {
    out.push([true, PF.MARK_US], [false, PF.START_STOP_US]);
    for (let i = 15; i >= 0; i--) out.push([true, PF.MARK_US], [false, PF.PAUSE_US[(w >> i) & 1]]);
    out.push([true, PF.MARK_US], [false, PF.START_STOP_US]);
  };
  for (let c = 0; c < copies; c++) {
    words.forEach((w, i) => {
      frame(w);
      // between messages: 16 ms, more between copies (channel 1 waits longest, as a LEGO remote does)
      out.push([false, i < words.length - 1 ? 16000 : (4 - ((w >> 12) & 3)) * 16000]);
    });
  }
  return out;
}

/**
 * The pieces of light as bytes for an 8N1 serial line: every byte is a start bit (0, light), 8 data
 * bits (least first; 0 = light) and a stop bit (1, dark). The start and stop bits break the pattern
 * for one bit (8.7 µs, a third of a 38 kHz period): the receiver does not notice.
 */
export function pfBytes(pulses) {
  const bits = [];
  for (const [on, us] of pulses) {
    const n = Math.max(1, Math.round(us / PF.BIT_US));
    for (let i = 0; i < n; i++) bits.push(on ? 0 : 1);
  }
  const out = [];
  for (let at = 0; at < bits.length; at += 10) {
    let b = 0;
    for (let i = 0; i < 8; i++) if ((bits[at + 1 + i] ?? 1) === 1) b |= 1 << i;
    out.push(b);
  }
  return Uint8Array.from(out);
}

/** Back from the serial bytes to the messages on the light (for the simulator and the tests). */
export function pfDecode(bytes) {
  const bits = [];
  for (const b of bytes) {
    bits.push(0);
    for (let i = 0; i < 8; i++) bits.push((b >> i) & 1);
    bits.push(1);
  }
  // light bursts: runs of 0 bits; a run of 1 bits shorter than 3 is the stop/start bit between bytes
  const marks = [];
  let i = 0;
  while (i < bits.length) {
    if (bits[i] === 1) {
      i++;
      continue;
    }
    const start = i;
    for (;;) {
      while (i < bits.length && bits[i] === 0) i++;
      let j = i;
      while (j < bits.length && bits[j] === 1) j++;
      if (j < bits.length && j - i <= 2) i = j;
      else break;
    }
    // a lone start bit inside a pause (one bit of light) is no mark
    if (i - start >= 8) marks.push(start);
  }
  const words = [];
  let word = null;
  let n = 0;
  for (let k = 1; k < marks.length; k++) {
    const us = (marks[k] - marks[k - 1]) * PF.BIT_US;
    // 16 bits in: the stop mark ends the message (its pause runs on into the gap before the next one)
    if (word !== null && n === 16) {
      if (us > 950) words.push(word);
      word = null;
    } else if (us > 950 && us < 1600) {
      word = 0;
      n = 0;
    } else if (word !== null && us > 300 && us < 950) {
      word = (word << 1) | (us > 526 ? 1 : 0);
      n++;
    } else word = null;
  }
  if (word !== null && n === 16) words.push(word); // the last message: its stop mark ends the stream
  return words.filter((w) => (0xf ^ (w >> 12) ^ ((w >> 8) & 0xf) ^ ((w >> 4) & 0xf)) === (w & 0xf));
}

// ---------------------------------------------------------------- transports

/** The RCX serial tower 9713 on a COM port or a USB-serial adapter, at 115200 baud for PF. */
export class PfSerialTowerTransport extends RawSerialTransport {
  get label() {
    return t('connect.rcxSerialTower');
  }

  get name() {
    return 'Power Functions IR';
  }

  async open() {
    this.port = await navigator.serial.requestPort({});
    await this.port.open({ baudRate: PF.BAUD, dataBits: 8, parity: 'none', stopBits: 1 });
    await this.port.setSignals?.({ dataTerminalReady: true, requestToSend: true }).catch(() => {});
    this.writer = this.port.writable.getWriter();
    this._readLoop();
  }
}

/** Simulated receivers: channel 1's red and blue outputs are motors 0 and 1 on the field, channel 2's 2 and 3… */
export class PfSimTransport {
  constructor({ robot = 1 } = {}) {
    this.robot = robot;
    this.ondisconnect = null;
    this.onbytes = null;
    this.words = []; // for the tests
  }

  static isSupported() {
    return true;
  }

  get label() {
    return t('connect.sim');
  }

  get name() {
    return 'Power Functions IR (sim)';
  }

  async open() {
    this.world = fieldBrick(this.robot, 8);
    this.world.drive = { ...this.world.drive, left: 0, right: 1, dirLeft: 1, dirRight: 1, synced: null };
    this.world.start();
  }

  async send(bytes) {
    for (const w of pfDecode(bytes)) {
      this.words.push(w);
      if (!(w & 0x4000)) continue; // only Combo PWM here
      const ch = (w >> 12) & 3;
      const power = (v) => (v === 0 || v === PF.BRAKE ? 0 : v < 8 ? Math.round((v * 100) / 7) : -Math.round(((16 - v) * 100) / 7));
      [(w >> 4) & 0xf, (w >> 8) & 0xf].forEach((v, k) => {
        const p = power(v);
        Object.assign(this.world.motors[ch * 2 + k], { power: p, run: p ? 0x20 : 0, limit: 0, tacho: 0 });
      });
    }
  }

  async close() {
    for (const mo of this.world?.motors ?? []) Object.assign(mo, { power: 0, run: 0, limit: 0 });
    this.world?.stop();
  }
}

// ---------------------------------------------------------------- client

/**
 * Power Functions receivers on channels 1–4: ports 1R, 1B, 2R, 2B… (R = the red output, B = blue).
 * Only the latest state goes out: while one message is on the air, newer settings wait and the
 * older ones are dropped. Turning motors get their command again every 0.3 s.
 */
export class PowerFunctionsIr {
  constructor(transport) {
    this.t = transport;
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.traffic = [];
    this.power = Array(8).fill(0);
    this.sent = Array(4).fill(null); // the last message per channel
    this._dirty = new Set();
    this._loop = null;
    this._closed = false;
  }

  _log(dir, hex) {
    this.traffic.push({ dir, hex, at: Date.now() });
    if (this.traffic.length > 200) this.traffic.splice(0, this.traffic.length - 200);
  }

  async connect() {
    this.t.ondisconnect = () => {
      this._closed = true;
      this.ondisconnect?.();
    };
    await this.t.open();
    this._closed = false;
    this._keep = setInterval(() => {
      for (let ch = 0; ch < 4; ch++) if (this.power[ch * 2] || this.power[ch * 2 + 1]) this._dirty.add(ch);
      this._kick();
    }, PF.KEEP_MS);
  }

  async disconnect() {
    try {
      await this.stopAllMotors();
      await this._loop;
    } catch {}
    clearInterval(this._keep);
    this._closed = true;
    this.t.ondisconnect = null;
    await this.t.close();
  }

  async getDeviceInfo() {
    return { name: this.t.name };
  }

  async setMotor(port, power) {
    if (port < 0 || port > 7) throw new Error(`no port ${port}`);
    this.power[port] = clamp(Number(power) || 0, -100, 100);
    this._dirty.add(port >> 1);
    return this._kick();
  }

  async stopAllMotors() {
    const used = [0, 1, 2, 3].filter((ch) => this.sent[ch] !== null || this.power[ch * 2] || this.power[ch * 2 + 1]);
    this.power.fill(0);
    this._brake = true;
    for (const ch of used.length ? used : [0]) this._dirty.add(ch);
    return this._kick();
  }

  _kick() {
    this._loop ??= this._run().finally(() => (this._loop = null));
    return this._loop;
  }

  async _run() {
    while (this._dirty.size && !this._closed) {
      const brake = this._brake;
      this._brake = false;
      const words = [...this._dirty].sort().map((ch) => {
        const v = (p) => (brake && !p ? PF.BRAKE : pfPwm(p));
        return pfComboPwm(ch, v(this.power[ch * 2]), v(this.power[ch * 2 + 1]));
      });
      this._dirty.clear();
      words.forEach((w) => (this.sent[(w >> 12) & 3] = w));
      const pulses = pfPulses(words);
      const bytes = pfBytes(pulses);
      this._log('tx', words.map((w) => w.toString(16).padStart(4, '0')).join(' '));
      await this.t.send(bytes);
      // the serial port takes the bytes at once; wait while they are on the air, so commands don't pile up
      await sleep(pulses.reduce((s, [, us]) => s + us, 0) / 1000);
    }
  }
}
