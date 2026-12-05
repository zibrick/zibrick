// LEGO Powered Up Remote Control (88010, "Handset") as a driving input for any robot.
// It speaks the same protocol as the hubs (lib/lwp3.js): the two button sides are
// ports 0 (left) and 1 (right), device 0x37, mode 0 sends one byte per change:
// 0x01 "+", 0xFF "−", 0x7F red, 0x00 released (as in node-poweredup, MIT).
// The green button is the hub button property; the light is on port 0x34.
import { PoweredUpHub, REQ, PROP, PROP_OP } from './lwp3.js';

export const REMOTE = { PLUS: 0x01, MINUS: 0xff, RED: 0x7f, RELEASED: 0x00 };
export const REMOTE_LIGHT_PORT = 0x34;
export const LEGO_COLOR = { off: 0, blue: 3, green: 6, yellow: 7, red: 9, white: 10 };

export class LegoRemote extends PoweredUpHub {
  constructor(transport) {
    super(transport, { kind: 'remote', motorPortIds: [], sensorPortIds: [] });
  }

  async connect() {
    await super.connect();
    await this._write(REQ.property(PROP.BUTTON, PROP_OP.ENABLE));
    await this._subscribe(0, 0);
    await this._subscribe(1, 0);
  }

  /** Both sides: 1 (+), −1 (−), 0; red: a red button is held; green: the green button. */
  get buttons() {
    const side = (port) => {
      const v = this.devices.get(port)?.value;
      return { dir: v === REMOTE.PLUS ? 1 : v === REMOTE.MINUS ? -1 : 0, red: v === REMOTE.RED };
    };
    const l = side(0);
    const r = side(1);
    return { left: l.dir, right: r.dir, red: l.red || r.red, green: this.button === 1 };
  }

  setLight(color) {
    return this._write(REQ.ledColor(color, REMOTE_LIGHT_PORT));
  }
}

/**
 * Buttons → joystick position for the drive store.
 * 'tank': each side drives its own wheels (as in LEGO's apps);
 * 'car': left side forward/back, right side turns (+ = right).
 */
export function remoteToStick({ left, right }, mode = 'tank') {
  if (mode === 'car') return { x: right, y: left };
  return { x: (left - right) / 2, y: (left + right) / 2 };
}
