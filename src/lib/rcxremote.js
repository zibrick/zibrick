// The RCX remote control (9738) heard through the RCX infrared tower: it sends message 0xD2 with
// a 16-bit mask of the keys held, again and again while they are held. Here it is a remote for any
// robot (stores/rcxRemote.js): A = left side, C = right side, as on the RIS Roverbot.
//
// Facts (no code taken): Kekoa Proudfoot's RCX opcode list (0xD2 remote command) and the key bits of
// BlissCA/lego-blockly, checked there on a real handset: low byte first.
import { RcxReader, RcxUsbTowerTransport, RcxSerialTowerTransport } from './rcx.js';

export const REMOTE_OP = 0xd2;
export const REMOTE_KEYS = {
  msg1: 0x0100, msg2: 0x0200, msg3: 0x0400,
  aFwd: 0x0800, bFwd: 0x1000, cFwd: 0x2000, aRev: 0x4000, bRev: 0x8000, cRev: 0x0001,
  p1: 0x0002, p2: 0x0004, p3: 0x0008, p4: 0x0010, p5: 0x0020,
  stop: 0x0040, beep: 0x0080,
};
const RELEASE_MS = 400; // no packet for this long = every key let go

/** The key mask → { a, b, c: −1 / 0 / 1, msg: 0–3, program: 0–5, stop, beep }. */
export function remoteKeys(word) {
  const k = REMOTE_KEYS;
  const dir = (f, r) => (word & f ? 1 : 0) - (word & r ? 1 : 0);
  return {
    a: dir(k.aFwd, k.aRev),
    b: dir(k.bFwd, k.bRev),
    c: dir(k.cFwd, k.cRev),
    msg: word & k.msg1 ? 1 : word & k.msg2 ? 2 : word & k.msg3 ? 3 : 0,
    program: [k.p1, k.p2, k.p3, k.p4, k.p5].findIndex((b) => word & b) + 1,
    stop: !!(word & k.stop),
    beep: !!(word & k.beep),
  };
}

/** Listens to the tower; onchange(keys) when what is held changes. */
export class RcxRemote {
  constructor(transport) {
    this.t = transport;
    this.ondisconnect = null;
    this.onchange = null;
    this.word = 0;
    this._timer = null;
    this.reader = new RcxReader(
      (op) => ((op & ~0x08) === REMOTE_OP ? 3 : 0),
      (msg) => this._set(msg[1] | (msg[2] << 8)),
    );
  }

  static kinds() {
    return { usb: RcxUsbTowerTransport, serial: RcxSerialTowerTransport };
  }

  _set(word) {
    clearTimeout(this._timer);
    if (word) this._timer = setTimeout(() => this._set(0), RELEASE_MS);
    if (word === this.word) return;
    this.word = word;
    this.onchange?.(remoteKeys(word));
  }

  async connect() {
    this.t.onbytes = (b) => this.reader.push(b);
    this.t.ondisconnect = () => {
      clearTimeout(this._timer);
      this.ondisconnect?.();
    };
    await this.t.open();
  }

  async disconnect() {
    clearTimeout(this._timer);
    this.t.ondisconnect = null;
    await this.t.close();
  }
}
